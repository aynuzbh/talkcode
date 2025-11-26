const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');
const WebSocket = require('ws');
const http = require('http');
const Database = require('./database');
const AIService = require('./ai-service');
const LocalDeploymentService = require('./local-deployment-service');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 信任代理设置
app.set('trust proxy', true);

// 速率限制
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15分钟
  max: 100, // 限制每个IP 15分钟内最多100个请求
  standardHeaders: true,
  legacyHeaders: false,
  // 使用更安全的keyGenerator来处理代理环境
  keyGenerator: (req) => {
    // 在信任代理的情况下，使用最左边的IP（原始客户端IP）
    return req.ip || req.connection.remoteAddress || req.socket.remoteAddress;
  },
  // 跳过信任代理验证
  validate: { trustProxy: false }
});
app.use('/api/', limiter);

// 初始化服务
const db = new Database();
const aiService = new AIService();
const deploymentService = new LocalDeploymentService();

// WebSocket连接管理
const clients = new Map();

wss.on('connection', (ws, req) => {
  const clientId = req.headers['sec-websocket-key'];
  clients.set(clientId, ws);

  ws.on('close', () => {
    clients.delete(clientId);
  });

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      // 处理WebSocket消息
      handleWebSocketMessage(clientId, data);
    } catch (error) {
      console.error('WebSocket消息处理错误:', error);
    }
  });
});

function handleWebSocketMessage(clientId, data) {
  const ws = clients.get(clientId);
  if (!ws) return;

  switch (data.type) {
    case 'subscribe':
      // 订阅项目更新
      ws.projectId = data.projectId;
      break;
    case 'ping':
      ws.send(JSON.stringify({ type: 'pong' }));
      break;
  }
}

function broadcastToProject(projectId, message) {
  clients.forEach((ws, clientId) => {
    if (ws.projectId === projectId && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  });
}

// API路由

// 获取所有配置
app.get('/api/config', async (req, res) => {
  try {
    const configs = await db.getAllConfig();
    res.json({ success: true, data: configs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 更新配置
app.post('/api/config', async (req, res) => {
  try {
    const { key, value } = req.body;
    await db.updateConfig(key, value);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 创建项目
app.post('/api/projects', async (req, res) => {
  try {
    const { name, description, language, prompt } = req.body;
    
    // 分配端口
    const port = await db.getNextAvailablePort();
    
    const projectId = await db.createProject(name, description, language, prompt);
    await db.updateProjectStatus(projectId, 'generating', port);
    
    const project = await db.getProject(projectId);
    
    // 异步生成代码（带流式传输）
    generateCodeForProject(projectId, prompt, language);
    
    res.json({ success: true, data: project });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 流式生成代码
app.get('/api/projects/:id/generate-stream', async (req, res) => {
  let isCompleted = false;
  
  // 设置超时，防止连接挂起
  const timeout = setTimeout(() => {
    if (!isCompleted) {
      console.log('生成超时，强制结束连接');
      isCompleted = true;
      res.write(`data: ${JSON.stringify({
        type: 'error',
        error: '生成超时，请重试'
      })}\n\n`);
      res.end();
    }
  }, 300000); // 5分钟超时

  // 处理客户端断开连接
  req.on('close', () => {
    if (!isCompleted) {
      console.log('客户端断开连接，取消生成');
      isCompleted = true;
      clearTimeout(timeout);
    }
  });

  try {
    const projectId = req.params.id;
    const project = await db.getProject(projectId);
    
    if (!project) {
      if (!isCompleted) {
        isCompleted = true;
        clearTimeout(timeout);
        return res.status(404).json({ success: false, error: '项目不存在' });
      }
    }

    // 设置SSE头部
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });

    // 更新项目状态
    await db.updateProjectStatus(projectId, 'generating');

    // 开始流式生成
    await aiService.generateCode(project.prompt, project.language, project.port, (progress) => {
      if (isCompleted) return;
      
      try {
        if (progress.type === 'progress') {
          // 发送进度更新
          res.write(`data: ${JSON.stringify({
            type: 'progress',
            content: progress.content,
            fullContent: progress.fullContent
          })}\n\n`);
        } else if (progress.type === 'complete') {
          if (!isCompleted) {
            isCompleted = true;
            clearTimeout(timeout);
            
            // 保存生成的文件
            saveGeneratedFiles(projectId, progress.files);
            
            // 发送完成消息
            res.write(`data: ${JSON.stringify({
              type: 'complete',
              files: progress.files
            })}\n\n`);
            
            // 更新项目状态
            db.updateProjectStatus(projectId, 'generated');
            
            // 广播更新
            broadcastToProject(projectId, {
              type: 'generation_complete',
              data: progress.files
            });
            
            res.end();
          }
        }
      } catch (progressError) {
        console.error('处理进度更新失败:', progressError);
        if (!isCompleted) {
          isCompleted = true;
          clearTimeout(timeout);
          res.write(`data: ${JSON.stringify({
            type: 'error',
            error: `处理进度更新失败: ${progressError.message}`
          })}\n\n`);
          res.end();
        }
      }
    });

  } catch (error) {
    console.error('流式生成代码失败:', error);
    if (!isCompleted) {
      isCompleted = true;
      clearTimeout(timeout);
      res.write(`data: ${JSON.stringify({
        type: 'error',
        error: error.message
      })}\n\n`);
      res.end();
    }
  }
});

// 获取项目
app.get('/api/projects/:id', async (req, res) => {
  try {
    const project = await db.getProject(req.params.id);
    if (!project) {
      return res.status(404).json({ success: false, error: '项目不存在' });
    }
    
    const files = await db.getProjectFiles(req.params.id);
    res.json({ success: true, data: { ...project, files } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 删除项目
app.delete('/api/projects/:id', async (req, res) => {
  try {
    const projectId = req.params.id;
    
    // 检查项目是否存在
    const project = await db.getProject(projectId);
    if (!project) {
      return res.status(404).json({ success: false, error: '项目不存在' });
    }
    
    // 删除项目相关数据
    await db.deleteProject(projectId);
    
    res.json({ success: true, message: '项目删除成功' });
  } catch (error) {
    console.error('删除项目失败:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 获取项目列表
app.get('/api/projects', async (req, res) => {
  try {
    const projects = await new Promise((resolve, reject) => {
      db.db.all('SELECT * FROM projects ORDER BY created_at DESC', (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
    
    res.json({ success: true, data: projects });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 重新生成文件
app.post('/api/projects/:id/regenerate/:filename?', async (req, res) => {
  try {
    const projectId = req.params.id;
    const filename = req.params.filename;
    
    const project = await db.getProject(projectId);
    if (!project) {
      return res.status(404).json({ success: false, error: '项目不存在' });
    }
    
    let files;
    if (filename) {
      // 重新生成单个文件
      const file = await aiService.regenerateFile(projectId, filename, project.prompt, project.language);
      await db.saveProjectFile(projectId, file.filename, file.content);
      files = [file];
    } else {
      // 重新生成所有文件
      files = await aiService.regenerateAllFiles(projectId);
      
      // 删除旧文件
      await new Promise((resolve, reject) => {
        db.db.run('DELETE FROM project_files WHERE project_id = ?', [projectId], (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      
      // 保存新文件
      for (const file of files) {
        await db.saveProjectFile(projectId, file.filename, file.content);
      }
    }
    
    // 广播更新
    broadcastToProject(projectId, {
      type: 'files_updated',
      data: files
    });
    
    res.json({ success: true, data: files });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 部署项目
app.post('/api/projects/:id/deploy', async (req, res) => {
  try {
    const projectId = req.params.id;
    
    // 更新项目状态为部署中
    await db.updateProjectStatus(projectId, 'deploying');
    
    // 异步部署
    deployProjectAsync(projectId);
    
    res.json({ success: true, message: '本地部署已开始' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 获取部署日志
app.get('/api/deployments/:id/logs', async (req, res) => {
  try {
    const logs = await deploymentService.getDeploymentLogs(req.params.id);
    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 获取项目生成日志
app.get('/api/projects/:id/logs', async (req, res) => {
  try {
    const projectId = req.params.id;
    const logs = await db.getProjectLogs(projectId);
    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 清空项目日志
app.delete('/api/projects/:id/logs', async (req, res) => {
  try {
    const projectId = req.params.id;
    await db.clearProjectLogs(projectId);
    res.json({ success: true, message: '日志清空成功' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 实时获取项目日志（SSE）
app.get('/api/projects/:id/logs-stream', async (req, res) => {
  try {
    const projectId = req.params.id;
    
    // 设置SSE头部
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });

    // 发送历史日志
    const historicalLogs = await db.getProjectLogs(projectId);
    res.write(`data: ${JSON.stringify({
      type: 'historical',
      logs: historicalLogs
    })}\n\n`);

    // 监听新的日志事件
    const logListener = (logData) => {
      if (logData.projectId === projectId) {
        res.write(`data: ${JSON.stringify({
          type: 'new_log',
          log: logData
        })}\n\n`);
      }
    };

    // 注册监听器
    global.logListeners = global.logListeners || [];
    global.logListeners.push(logListener);

    // 清理连接
    req.on('close', () => {
      const index = global.logListeners.indexOf(logListener);
      if (index > -1) {
        global.logListeners.splice(index, 1);
      }
    });

  } catch (error) {
    console.error('获取项目日志失败:', error);
    res.write(`data: ${JSON.stringify({
      type: 'error',
      error: error.message
    })}\n\n`);
    res.end();
  }
});

// 保存生成的文件
async function saveGeneratedFiles(projectId, files) {
  try {
    // 保存文件到数据库
    for (const file of files) {
      await db.saveProjectFile(projectId, file.filename, file.content);
    }
  } catch (error) {
    console.error('保存文件失败:', error);
    throw error;
  }
}

// 异步函数：生成代码
async function generateCodeForProject(projectId, prompt, language) {
  try {
    // 获取项目端口
    const project = await db.getProject(projectId);
    const port = project ? project.port : 3000;
    
    const files = await aiService.generateCode(prompt, language, port);
    
    // 保存文件到数据库
    await saveGeneratedFiles(projectId, files);
    
    // 更新项目状态
    await db.updateProjectStatus(projectId, 'generated');
    
    // 广播更新
    broadcastToProject(projectId, {
      type: 'generation_complete',
      data: files
    });
    
  } catch (error) {
    console.error('代码生成失败:', error);
    await db.updateProjectStatus(projectId, 'error');
    
    broadcastToProject(projectId, {
      type: 'generation_error',
      data: error.message
    });
  }
}

// 异步函数：部署项目
async function deployProjectAsync(projectId) {
  try {
    const result = await deploymentService.deployProject(projectId);
    
    // 广播部署完成
    broadcastToProject(projectId, {
      type: 'deployment_complete',
      data: {
        ...result,
        url: `http://localhost:${result.port}`
      }
    });
    
  } catch (error) {
    console.error('部署失败:', error);
    await db.updateProjectStatus(projectId, 'deployment_error');
    
    broadcastToProject(projectId, {
      type: 'deployment_error',
      data: error.message
    });
  }
}



// 管理员页面
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// 主页
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 启动服务器
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`服务器运行在端口 ${PORT}`);
  console.log(`访问地址: http://localhost:${PORT}`);
});

// 优雅关闭
process.on('SIGINT', () => {
  console.log('正在关闭服务器...');
  server.close(() => {
    db.close();
    process.exit(0);
  });
});