# 出口成码平台 - AI应用生成器

一个基于AI的自动化应用生成平台，支持多种编程语言，提供本地部署和项目管理功能。

## 🚀 功能特性

### 核心功能
- **AI代码生成**：基于自然语言描述自动生成完整应用
- **多语言支持**：支持JavaScript、Python、Java、C++、Go、Rust等多种编程语言
- **本地部署**：项目自动部署到本地目录，通过端口访问
- **实时预览**：生成过程中实时显示代码和进度
- **项目管理**：完整的项目生命周期管理

### 管理功能
- **管理员后台**：项目列表、配置管理、系统监控
- **响应式设计**：支持桌面和移动设备
- **主题切换**：支持明暗主题
- **配置管理**：AI服务配置、部署参数设置

## 📋 系统要求

### 基础要求
- Node.js 16.0+
- npm 7.0+
- SQLite3

### 可选组件
- Ollama（用于本地AI模型）
- OpenAI API密钥（用于云端AI服务）

## 🛠️ 安装部署

### 1. 克隆项目
```bash
git clone https://github.com/aynuzbh/talkcode.git
cd talkcode
```

### 2. 安装依赖
```bash
npm install
```

### 3. 配置环境变量
```bash
# 复制环境变量模板
cp .env.example .env

# 编辑配置文件
nano .env
```

### 4. 启动服务
```bash
# 开发模式
npm run dev

# 生产模式
npm start
```

### 5. 访问应用
- 主页：http://localhost:3000
- 管理后台：http://localhost:3000/admin.html

## 📖 使用指南

### 基本使用流程

1. **创建项目**
   - 在主页填写项目名称、描述
   - 选择编程语言
   - 输入应用需求描述

2. **生成代码**
   - 点击"生成应用"按钮
   - 实时查看生成进度
   - 等待代码生成完成

3. **部署应用**
   - 代码生成完成后自动部署
   - 通过分配的端口访问应用
   - 访问地址格式：`http://localhost:端口号`

4. **管理项目**
   - 在管理后台查看所有项目
   - 管理项目状态和配置
   - 监控系统运行状态

### 管理后台功能

#### AI配置
- **OpenAI配置**：API密钥、基础URL、模型选择
- **本地模型配置**：Ollama连接设置

#### 部署配置
- **部署路径**：项目文件存储目录（默认：/workspace/projects）
- **端口设置**：起始端口号（默认：1000）
- **项目限制**：最大项目数量
- **自动清理**：定期清理未使用项目

## 🔧 配置说明

### AI服务配置

#### OpenAI配置
```javascript
{
  "openai_api_key": "your-api-key",
  "openai_base_url": "https://api.openai.com/v1",
  "openai_model": "gpt-4"
}
```

#### Ollama配置
```bash
# 启动Ollama服务
OLLAMA_HOST=0.0.0.0:8888 ollama serve

# 设置客户端连接
export OLLAMA_HOST=http://localhost:8888
```

### 部署配置
```javascript
{
  "deploy_path": "/workspace/projects",
  "port_start": "1000",
  "max_projects": "50",
  "auto_cleanup": "false"
}
```

## 📁 项目结构

```
ai-app-generator/
├── public/                 # 前端静态文件
│   ├── index.html         # 主页面
│   ├── admin.html         # 管理后台
│   ├── app.js            # 主页面逻辑
│   └── admin.js          # 管理后台逻辑
├── src/                   # 源代码
│   ├── server.js         # 主服务器
│   ├── database.js       # 数据库操作
│   ├── ai-service.js     # AI服务
│   └── local-deployment-service.js # 本地部署服务
├── projects/              # 生成的项目存储目录
├── package.json          # 项目依赖
└── README.md            # 项目文档
```

## 🎯 支持的编程语言

| 语言 | 版本 | 框架支持 | 说明 |
|------|------|----------|------|
| JavaScript | ES6+ | React, Vue, Express | Web应用开发 |
| Python | 3.8+ | Django, Flask | 数据科学、Web开发 |
| Java | 11+ | Spring Boot | 企业级应用 |
| Go | 1.19+ | Gin, Echo | 高性能服务 |
| Rust | 1.70+ | Actix, Rocket | 系统编程 |
| C++ | C++17 | Qt, Boost | 系统应用 |
| TypeScript | 4.5+ | Angular, NestJS | 类型安全JS |
| PHP | 8.0+ | Laravel | Web开发 |

## 🔌 API接口

### 项目管理
```bash
# 获取项目列表
GET /api/projects

# 创建项目
POST /api/projects
{
  "name": "项目名称",
  "description": "项目描述",
  "language": "javascript",
  "prompt": "应用需求描述"
}

# 获取项目详情
GET /api/projects/:id

# 删除项目
DELETE /api/projects/:id
```

### 配置管理
```bash
# 获取配置
GET /api/config

# 更新配置
POST /api/config
{
  "key": "config_key",
  "value": "config_value"
}
```

## 🚨 故障排除

### 常见问题

#### 1. 端口冲突
```bash
# 检查端口占用
netstat -tlnp | grep :3000

# 修改端口
PORT=3001 npm start
```

#### 2. 数据库问题
```bash
# 删除数据库重新初始化
rm app_generator.db
npm start
```

#### 3. AI服务连接失败
- 检查API密钥是否正确
- 验证网络连接
- 确认Ollama服务状态

#### 4. 项目部署失败
- 检查部署目录权限
- 确认端口可用性
- 查看错误日志

### 日志查看
```bash
# 查看应用日志
npm run dev

# 查看数据库日志
sqlite3 app_generator.db ".dump"
```

## 🤝 贡献指南

### 开发环境设置
1. Fork项目
2. 创建功能分支
3. 提交更改
4. 创建Pull Request

### 代码规范
- 使用ESLint进行代码检查
- 遵循JavaScript Standard Style
- 添加适当的注释和文档

## 📄 许可证

本项目采用 MIT 许可证 - 查看 [LICENSE](LICENSE) 文件了解详情。

## 🆘 支持

如果您遇到问题或有建议，请：

1. 查看[常见问题](#故障排除)
2. 搜索现有的[Issues](../../issues)
3. 创建新的Issue描述问题

## 🔄 更新日志

### v1.0.0 (2024-01-XX)
- ✨ 初始版本发布
- 🚀 支持多语言代码生成
- 📱 响应式管理后台
- 🔧 本地部署功能
- 🎨 主题切换支持

---

**出口成码平台** - 让AI为您创造代码，让创意变为现实！