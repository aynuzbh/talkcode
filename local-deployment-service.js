const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const Database = require('./database');

class LocalDeploymentService {
  constructor() {
    this.db = new Database();
    this.projectsDir = '/workspace/projects';
  }

  async deployProject(projectId) {
    try {
      const project = await this.db.getProject(projectId);
      if (!project) {
        throw new Error('项目不存在');
      }

      // 获取项目文件
      const files = await this.db.getProjectFiles(projectId);
      if (files.length === 0) {
        throw new Error('项目没有文件');
      }

      // 为项目分配端口
      const port = await this.db.getNextAvailablePort();
      
      // 更新项目信息
      await this.db.updateProjectStatus(projectId, 'deploying', port);
      
      // 重新获取项目信息（包含端口）
      const updatedProject = await this.db.getProject(projectId);

      // 创建部署记录
      const deploymentId = await this.db.createDeployment(projectId, 'localhost');

      // 执行本地部署
      await this.executeLocalDeployment(deploymentId, updatedProject, files);

      return { success: true, deploymentId, port };

    } catch (error) {
      console.error('部署失败:', error);
      throw new Error(`部署失败: ${error.message}`);
    }
  }

  async executeLocalDeployment(deploymentId, project, files) {
    let deploymentLogs = '';

    try {
      deploymentLogs += '开始本地部署\n';
      
      // 1. 创建项目目录
      const projectPath = path.join(this.projectsDir, `project-${project.id}`);
      await this.createProjectDirectory(projectPath, deploymentLogs);

      // 2. 写入项目文件
      await this.writeProjectFiles(files, projectPath, deploymentLogs);

      // 3. 检测项目类型并安装依赖
      const projectType = await this.detectProjectType(projectPath, deploymentLogs);
      
      if (projectType === 'python') {
        await this.installPythonDependencies(projectPath, deploymentLogs);
      } else if (projectType === 'node') {
        await this.installNodeDependencies(projectPath, deploymentLogs);
      } else if (projectType === 'static') {
        // 静态文件项目，无需安装依赖
        deploymentLogs += '静态文件项目，无需安装依赖\n';
      }

      // 4. 启动项目
      await this.startProject(project, projectPath, projectType, deploymentLogs);

      deploymentLogs += '部署完成\n';
      
      // 更新部署状态
      await this.db.updateDeploymentStatus(deploymentId, 'success', deploymentLogs);
      await this.db.updateProjectStatus(project.id, 'deployed', project.port);

      return deploymentLogs;

    } catch (error) {
      deploymentLogs += `部署错误: ${error.message}\n`;
      await this.db.updateDeploymentStatus(deploymentId, 'failed', deploymentLogs);
      throw error;
    }
  }

  async createProjectDirectory(projectPath, logs) {
    try {
      // 确保projects目录存在
      if (!fs.existsSync(this.projectsDir)) {
        fs.mkdirSync(this.projectsDir, { recursive: true });
      }
      
      // 创建项目目录
      if (fs.existsSync(projectPath)) {
        // 清理现有目录
        fs.rmSync(projectPath, { recursive: true, force: true });
      }
      fs.mkdirSync(projectPath, { recursive: true });
      
      logs += `创建项目目录: ${projectPath}\n`;
    } catch (error) {
      logs += `创建目录失败: ${error.message}\n`;
      throw error;
    }
  }

  async writeProjectFiles(files, projectPath, logs) {
    for (const file of files) {
      try {
        const filePath = path.join(projectPath, file.filename);
        const dirPath = path.dirname(filePath);
        
        // 创建目录结构
        if (!fs.existsSync(dirPath)) {
          fs.mkdirSync(dirPath, { recursive: true });
        }
        
        // 写入文件
        fs.writeFileSync(filePath, file.content, 'utf8');
        
        // 设置可执行权限（如果需要）
        if (file.filename.endsWith('.sh') || file.filename.startsWith('bin/')) {
          fs.chmodSync(filePath, '755');
        }
        
        logs += `写入文件: ${file.filename}\n`;
      } catch (error) {
        logs += `写入文件失败 ${file.filename}: ${error.message}\n`;
        throw error;
      }
    }
  }

  async detectProjectType(projectPath, logs) {
    try {
      // 检查是否有package.json
      const packageJsonPath = path.join(projectPath, 'package.json');
      if (fs.existsSync(packageJsonPath)) {
        logs += '检测到Node.js项目\n';
        return 'node';
      }

      // 检查是否有requirements.txt或main.py
      const requirementsPath = path.join(projectPath, 'requirements.txt');
      const mainPyPath = path.join(projectPath, 'main.py');
      const appPyPath = path.join(projectPath, 'app.py');
      
      if (fs.existsSync(requirementsPath) || fs.existsSync(mainPyPath) || fs.existsSync(appPyPath)) {
        logs += '检测到Python项目\n';
        return 'python';
      }

      // 检查是否有HTML文件
      const htmlFiles = fs.readdirSync(projectPath).filter(file => file.endsWith('.html'));
      if (htmlFiles.length > 0) {
        logs += '检测到静态文件项目\n';
        return 'static';
      }

      logs += '无法确定项目类型，默认为静态文件\n';
      return 'static';
    } catch (error) {
      logs += `检测项目类型失败: ${error.message}\n`;
      return 'static';
    }
  }

  async installNodeDependencies(projectPath, logs) {
    try {
      logs += '安装Node.js依赖...\n';
      
      // 检查是否有npm或yarn
      try {
        execSync('npm --version', { stdio: 'pipe' });
        execSync('npm install', { cwd: projectPath, stdio: 'pipe' });
        logs += 'Node.js依赖安装完成\n';
      } catch (error) {
        throw new Error('Node.js依赖安装失败，请确保已安装npm');
      }
    } catch (error) {
      logs += `安装Node.js依赖失败: ${error.message}\n`;
      throw error;
    }
  }

  async installPythonDependencies(projectPath, logs) {
    try {
      logs += '安装Python依赖...\n';
      
      const requirementsPath = path.join(projectPath, 'requirements.txt');
      if (fs.existsSync(requirementsPath)) {
        try {
          execSync('pip3 --version', { stdio: 'pipe' });
          execSync(`pip3 install -r requirements.txt`, { cwd: projectPath, stdio: 'pipe' });
          logs += 'Python依赖安装完成\n';
        } catch (error) {
          throw new Error('Python依赖安装失败，请确保已安装pip3');
        }
      } else {
        logs += '未找到requirements.txt，跳过依赖安装\n';
      }
    } catch (error) {
      logs += `安装Python依赖失败: ${error.message}\n`;
      throw error;
    }
  }

  async startProject(project, projectPath, projectType, logs) {
    try {
      logs += `启动${projectType}项目...\n`;
      
      const startScriptPath = path.join(projectPath, 'start.sh');
      let startCommand = '';

      switch (projectType) {
        case 'node':
          // 检查package.json中的scripts
          const packageJsonPath = path.join(projectPath, 'package.json');
          if (fs.existsSync(packageJsonPath)) {
            const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            if (packageJson.scripts && packageJson.scripts.start) {
              startCommand = `npm start`;
            } else {
              startCommand = `node server.js`;
            }
          } else {
            startCommand = `node server.js`;
          }
          break;
          
        case 'python':
          const mainPyPath = path.join(projectPath, 'main.py');
          const appPyPath = path.join(projectPath, 'app.py');
          const serverPyPath = path.join(projectPath, 'server.py');
          
          if (fs.existsSync(appPyPath)) {
            startCommand = `python3 app.py`;
          } else if (fs.existsSync(mainPyPath)) {
            startCommand = `python3 main.py`;
          } else if (fs.existsSync(serverPyPath)) {
            startCommand = `python3 server.py`;
          } else {
            startCommand = `python3 app.py`;
          }
          break;
          
        case 'static':
          // 静态文件项目，启动简单的HTTP服务器
          startCommand = `python3 -m http.server ${project.port}`;
          break;
          
        default:
          throw new Error('不支持的项目类型');
      }

      // 创建启动脚本
      const scriptContent = `#!/bin/bash
cd "${projectPath}"
echo "Starting project on port ${project.port}..."
${startCommand}
`;
      
      fs.writeFileSync(startScriptPath, scriptContent, 'utf8');
      fs.chmodSync(startScriptPath, '755');

      // 启动项目（后台运行）
      try {
        // 使用nohup在后台启动
        execSync(`nohup bash "${startScriptPath}" > "${projectPath}/app.log" 2>&1 & echo $!`, { 
          cwd: projectPath, 
          stdio: 'pipe' 
        });
        
        // 等待一下让进程启动
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        logs += `项目启动成功，端口: ${project.port}\n`;
        logs += `访问地址: http://localhost:${project.port}\n`;
        logs += `日志文件: ${projectPath}/app.log\n`;
        
      } catch (error) {
        throw new Error(`启动项目失败: ${error.message}`);
      }

    } catch (error) {
      logs += `启动项目失败: ${error.message}\n`;
      throw error;
    }
  }

  async getDeploymentLogs(deploymentId) {
    try {
      const deployment = await this.db.getDeployment(deploymentId);
      return deployment ? deployment.logs || '' : '';
    } catch (error) {
      console.error('获取部署日志失败:', error);
      return '';
    }
  }

  async stopProject(projectId) {
    try {
      const project = await this.db.getProject(projectId);
      if (!project || !project.port) {
        throw new Error('项目信息不完整');
      }

      // 查找并终止占用该端口的进程
      try {
        execSync(`lsof -ti:${project.port} | xargs kill -9`, { stdio: 'pipe' });
        return { success: true, message: '项目已停止' };
      } catch (error) {
        // 没有进程占用该端口
        return { success: true, message: '项目未运行' };
      }
    } catch (error) {
      throw new Error(`停止项目失败: ${error.message}`);
    }
  }
}

module.exports = LocalDeploymentService;