const axios = require('axios');
const Database = require('./database');

class AIService {
  constructor() {
    this.db = new Database();
  }

  async generateCode(prompt, language, port = null, onProgress = null) {
    try {
      // 获取AI配置
      const apiKey = await this.db.getConfig('openai_api_key');
      const baseUrl = await this.db.getConfig('openai_base_url');
      const model = await this.db.getConfig('openai_model');

      // 如果没有传入端口，使用默认端口
      const targetPort = port || 3000;
      
      // 构建完整的提示词
      const fullPrompt = `请使用${language}＋sqlite生成一个${prompt}应用，要求所有文件都处于根目录，无需任何文件夹，分别输出各文件（无需readme、sh启动脚本等非必要文件）。

**重要端口要求：**
1. 必须在代码中明确指定端口为 ${targetPort}
2. Node.js应用：使用 const port = ${targetPort}; 或 process.env.PORT = ${targetPort};
3. Python应用：使用 app.run(port=${targetPort}) 或 port=${targetPort}
4. 确保服务监听在 ${targetPort} 端口上

请按以下格式输出，每个文件用---分隔：
文件名: filename.ext
\`\`\`语言
文件内容
\`\`\`

示例：
文件名: app.js
\`\`\`javascript
console.log('Hello World');
\`\`\`
---
文件名: package.json
\`\`\`json
{"name": "app"}
\`\`\`
---
文件名: index.html
\`\`\`html
<!DOCTYPE html>
<html>
<head>
    <title>App</title>
</head>
<body>
    <h1>Hello World</h1>
</body>
</html>
\`\`\``;

      // 使用流式传输
      const response = await axios.post(`${baseUrl}/chat/completions`, {
        model: model,
        messages: [
          {
            role: 'system',
            content: '你是一个专业的代码生成助手，能够根据用户需求生成完整的应用程序代码。请严格按照要求的格式输出。'
          },
          {
            role: 'user',
            content: fullPrompt
          }
        ],
        temperature: 0.7,
        stream: true
      }, {
        headers: {
          ...(apiKey && { 'Authorization': `Bearer ${apiKey}` }),
          'Content-Type': 'application/json'
        },
        responseType: 'stream'
      });

      let content = '';
      let buffer = '';

      return new Promise((resolve, reject) => {
        let isResolved = false;
        let contentLength = 0;
        const maxContentLength = 1000000; // 限制最大内容长度，防止内存溢出
        
        response.data.on('data', (chunk) => {
          if (isResolved) return;
          
          const lines = chunk.toString().split('\n');
          
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6);
              
              if (data === '[DONE]') {
                if (!isResolved) {
                  isResolved = true;
                  // 流结束，解析完整内容
                  const files = this.parseGeneratedCode(content);
                  if (onProgress) {
                    onProgress({ type: 'complete', files });
                  }
                  resolve(files);
                }
                return;
              }
              
              try {
                const json = JSON.parse(data);
                const delta = json.choices?.[0]?.delta?.content;
                
                if (delta) {
                  // 检查内容长度，防止内存溢出
                  contentLength += delta.length;
                  if (contentLength > maxContentLength) {
                    if (!isResolved) {
                      isResolved = true;
                      reject(new Error('生成内容过长，可能存在内存溢出风险'));
                    }
                    return;
                  }
                  
                  content += delta;
                  buffer += delta;
                  
                  // 实时发送进度
                  if (onProgress) {
                    onProgress({ 
                      type: 'progress', 
                      content: delta,
                      fullContent: content 
                    });
                  }
                }
              } catch (e) {
                // 忽略解析错误，继续处理
                console.warn('解析流数据失败:', e.message);
              }
            }
          }
        });

        response.data.on('error', (error) => {
          if (!isResolved) {
            isResolved = true;
            console.error('流式传输错误:', error);
            reject(new Error(`流式传输错误: ${error.message}`));
          }
        });

        response.data.on('end', () => {
          if (!isResolved && content && content.trim()) {
            isResolved = true;
            try {
              const files = this.parseGeneratedCode(content);
              if (onProgress) {
                onProgress({ type: 'complete', files });
              }
              resolve(files);
            } catch (parseError) {
              console.error('解析生成内容失败:', parseError);
              reject(new Error(`解析生成内容失败: ${parseError.message}`));
            }
          }
        });
      });

    } catch (error) {
      console.error('AI生成代码失败:', error);
      throw new Error(`AI生成代码失败: ${error.message}`);
    }
  }

  parseGeneratedCode(content) {
    const files = [];
    const sections = content.split('---').filter(section => section.trim());

    for (const section of sections) {
      const lines = section.trim().split('\n');
      let filename = '';
      let language = '';
      let codeContent = '';
      let inCodeBlock = false;

      for (let i = 0; i < lines.length; i++) {
        const originalLine = lines[i];
        const line = originalLine.trim();
        
        if (line.startsWith('文件名:')) {
          filename = line.replace('文件名:', '').trim();
        } else if (line.startsWith('```')) {
          if (!inCodeBlock) {
            language = line.replace('```', '').trim();
            inCodeBlock = true;
            codeContent = '';
          } else {
            inCodeBlock = false;
            // 保存文件
            if (filename && codeContent) {
              files.push({
                filename,
                language,
                content: codeContent
              });
            }
          }
        } else if (inCodeBlock) {
          codeContent += originalLine + '\n';
        }
      }
    }

    return files;
  }

  async regenerateFile(projectId, filename, prompt, language) {
    try {
      const project = await this.db.getProject(projectId);
      if (!project) {
        throw new Error('项目不存在');
      }

      // 获取项目所有文件
      const existingFiles = await this.db.getProjectFiles(projectId);
      
      // 构建重新生成的提示词
      const fileContext = existingFiles.map(f => `文件名: ${f.filename}\n内容:\n${f.content.substring(0, 500)}...`).join('\n\n');
      
      const fullPrompt = `我需要重新生成项目中的${filename}文件。

项目描述: ${project.description}
语言: ${language}
原始需求: ${prompt}

当前项目文件结构:
${fileContext}

请重新生成${filename}文件，确保与其他文件兼容。只输出这一个文件的内容，格式如下：

文件名: ${filename}
\`\`\`${language}
文件内容
\`\`\``;

      const apiKey = await this.db.getConfig('openai_api_key');
      const baseUrl = await this.db.getConfig('openai_base_url');
      const model = await this.db.getConfig('openai_model');

      const response = await axios.post(`${baseUrl}/chat/completions`, {
        model: model,
        messages: [
          {
            role: 'system',
            content: '你是一个专业的代码生成助手，能够根据用户需求重新生成特定的文件。'
          },
          {
            role: 'user',
            content: fullPrompt
          }
        ],
        temperature: 0.7,
        stream: false
      }, {
        headers: {
          ...(apiKey && { 'Authorization': `Bearer ${apiKey}` }),
          'Content-Type': 'application/json'
        }
      });

      const content = response.data.choices[0].message.content;
      const parsedFiles = this.parseGeneratedCode(content);
      
      if (parsedFiles.length > 0) {
        return parsedFiles[0];
      } else {
        throw new Error('未能解析生成的文件内容');
      }

    } catch (error) {
      console.error('重新生成文件失败:', error);
      throw new Error(`重新生成文件失败: ${error.message}`);
    }
  }

  async regenerateAllFiles(projectId) {
    try {
      const project = await this.db.getProject(projectId);
      if (!project) {
        throw new Error('项目不存在');
      }

      return await this.generateCode(project.prompt, project.language, project.port);

    } catch (error) {
      console.error('重新生成所有文件失败:', error);
      throw new Error(`重新生成所有文件失败: ${error.message}`);
    }
  }
}

module.exports = AIService;