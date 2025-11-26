const sqlite3 = require('sqlite3').verbose();
const path = require('path');

class Database {
  constructor() {
    this.db = new sqlite3.Database(path.join(__dirname, 'app_generator.db'));
    this.initialized = false;
    this.initPromise = this.init();
  }

  async init() {
    return new Promise((resolve, reject) => {
      this.db.serialize(() => {
        // 创建配置表
        this.db.run(`
          CREATE TABLE IF NOT EXISTS config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            description TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `, (err) => {
          if (err) {
            console.error('创建config表失败:', err);
            reject(err);
            return;
          }
        });

        // 创建项目表
        this.db.run(`
          CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            language TEXT NOT NULL,
            prompt TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            port INTEGER,
            domain TEXT,
            files TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `, (err) => {
          if (err) {
            console.error('创建projects表失败:', err);
            reject(err);
            return;
          }
        });

        // 创建文件表
        this.db.run(`
          CREATE TABLE IF NOT EXISTS project_files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL,
            filename TEXT NOT NULL,
            content TEXT NOT NULL,
            regenerated_count INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects (id)
          )
        `, (err) => {
          if (err) {
            console.error('创建project_files表失败:', err);
            reject(err);
            return;
          }
        });

        // 创建部署记录表
        this.db.run(`
          CREATE TABLE IF NOT EXISTS deployments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL,
            server_ip TEXT,
            status TEXT DEFAULT 'pending',
            logs TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects (id)
          )
        `, (err) => {
          if (err) {
            console.error('创建deployments表失败:', err);
            reject(err);
            return;
          }
        });

        // 创建项目日志表
        this.db.run(`
          CREATE TABLE IF NOT EXISTS project_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL,
            level TEXT NOT NULL DEFAULT 'info',
            message TEXT NOT NULL,
            data TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (project_id) REFERENCES projects (id)
          )
        `, (err) => {
          if (err) {
            console.error('创建project_logs表失败:', err);
            reject(err);
            return;
          }
        });

        // 插入默认配置
        this.insertDefaultConfig().then(() => {
          this.initialized = true;
          resolve();
        }).catch(reject);
      });
    });
  }

  async waitForInit() {
    if (!this.initialized) {
      await this.initPromise;
    }
  }

  async insertDefaultConfig() {
    const defaultConfigs = [
      {
        key: 'openai_api_key',
        value: '',
        description: 'OpenAI API密钥'
      },
      {
        key: 'openai_base_url',
        value: 'https://api.openai.com/v1',
        description: 'OpenAI API基础URL'
      },
      {
        key: 'openai_model',
        value: 'claude-4.5-sonnet',
        description: 'OpenAI模型名称'
      },
      {
        key: 'port_start',
        value: '1000',
        description: '端口分配起始值'
      }
    ];

    for (const config of defaultConfigs) {
      await new Promise((resolve, reject) => {
        this.db.run(`
          INSERT OR IGNORE INTO config (key, value, description)
          VALUES (?, ?, ?)
        `, [config.key, config.value, config.description], (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
// 单独更新需要修正的配置项（只更新特定值）
await this.updateConfigIfNotSet('port_start', '1000');
}

async updateConfigIfNotSet(key, value) {
  return new Promise((resolve, reject) => {
    this.db.run(`
      UPDATE config 
      SET value = ?, updated_at = CURRENT_TIMESTAMP 
      WHERE key = ? AND value = '10001'
    `, [value, key], (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}
  // 获取配置
  async getConfig(key) {
    await this.waitForInit();
    return new Promise((resolve, reject) => {
      this.db.get('SELECT value FROM config WHERE key = ?', [key], (err, row) => {
        if (err) reject(err);
        else resolve(row ? row.value : null);
      });
    });
  }

  // 更新配置
  updateConfig(key, value) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        UPDATE config 
        SET value = ?, updated_at = CURRENT_TIMESTAMP 
        WHERE key = ?
      `, [value, key], function(err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });
  }

  // 获取所有配置
  getAllConfig() {
    return new Promise((resolve, reject) => {
      this.db.all('SELECT * FROM config', (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  // 创建项目
  createProject(name, description, language, prompt) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        INSERT INTO projects (name, description, language, prompt)
        VALUES (?, ?, ?, ?)
      `, [name, description, language, prompt], function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      });
    });
  }

  // 获取项目
  getProject(id) {
    return new Promise((resolve, reject) => {
      this.db.get('SELECT * FROM projects WHERE id = ?', [id], (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }

  // 更新项目状态
  updateProjectStatus(id, status, port = null, domain = null) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        UPDATE projects 
        SET status = ?, port = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [status, port, id], function(err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });
  }

  // 保存项目文件
  saveProjectFile(projectId, filename, content) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        INSERT OR IGNORE INTO project_files (project_id, filename, content, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      `, [projectId, filename, content], function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      });
    });
  }

  // 获取项目文件
  getProjectFiles(projectId) {
    return new Promise((resolve, reject) => {
      this.db.all('SELECT * FROM project_files WHERE project_id = ?', [projectId], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  // 删除项目文件
  deleteProjectFile(projectId, filename) {
    return new Promise((resolve, reject) => {
      this.db.run('DELETE FROM project_files WHERE project_id = ? AND filename = ?', [projectId, filename], function(err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });
  }

  // 获取下一个可用端口
  getNextAvailablePort() {
    return new Promise((resolve, reject) => {
      this.db.get('SELECT value FROM config WHERE key = "port_start"', [], (err, row) => {
        if (err) {
          reject(err);
          return;
        }
        
        const portStart = parseInt(row.value);
        
        this.db.get('SELECT MAX(port) as max_port FROM projects WHERE port IS NOT NULL', [], (err, row) => {
          if (err) {
            reject(err);
            return;
          }
          
          const maxPort = row.max_port ? parseInt(row.max_port) : portStart - 1;
          resolve(maxPort + 1);
        });
      });
    });
  }



  // 创建部署记录
  createDeployment(projectId, serverIp) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        INSERT INTO deployments (project_id, server_ip)
        VALUES (?, ?)
      `, [projectId, serverIp], function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      });
    });
  }

  // 更新部署状态
  updateDeploymentStatus(id, status, logs = null) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        UPDATE deployments 
        SET status = ?, logs = ?
        WHERE id = ?
      `, [status, logs, id], function(err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });
  }

  // 添加项目日志
  addProjectLog(projectId, level, message, data = null) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        INSERT INTO project_logs (project_id, level, message, data)
        VALUES (?, ?, ?, ?)
      `, [projectId, level, message, JSON.stringify(data)], function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      });
    });
  }

  // 获取项目日志
  getProjectLogs(projectId, limit = 100) {
    return new Promise((resolve, reject) => {
      this.db.all(`
        SELECT * FROM project_logs 
        WHERE project_id = ? 
        ORDER BY created_at DESC 
        LIMIT ?
      `, [projectId, limit], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  // 清理旧日志
  cleanOldLogs(projectId, daysToKeep = 7) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        DELETE FROM project_logs 
        WHERE project_id = ? AND created_at < datetime('now', '-${daysToKeep} days')
      `, [projectId], function(err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });
  }

  // 清空项目日志
  clearProjectLogs(projectId) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        DELETE FROM project_logs 
        WHERE project_id = ?
      `, [projectId], function(err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });
  }

  // 删除项目（级联删除相关数据）
  deleteProject(projectId) {
    return new Promise((resolve, reject) => {
      // 开始事务
      this.db.serialize(() => {
        this.db.run('BEGIN TRANSACTION');
        
        // 删除项目文件
        this.db.run(`
          DELETE FROM project_files 
          WHERE project_id = ?
        `, [projectId], (err) => {
          if (err) {
            this.db.run('ROLLBACK');
            reject(err);
            return;
          }
        });
        
        // 删除部署记录
        this.db.run(`
          DELETE FROM deployments 
          WHERE project_id = ?
        `, [projectId], (err) => {
          if (err) {
            this.db.run('ROLLBACK');
            reject(err);
            return;
          }
        });
        
        // 删除项目日志
        this.db.run(`
          DELETE FROM project_logs 
          WHERE project_id = ?
        `, [projectId], (err) => {
          if (err) {
            this.db.run('ROLLBACK');
            reject(err);
            return;
          }
        });
        
        // 删除项目
        this.db.run(`
          DELETE FROM projects 
          WHERE id = ?
        `, [projectId], (err) => {
          if (err) {
            this.db.run('ROLLBACK');
            reject(err);
            return;
          }
        });
        
        // 提交事务
        this.db.run('COMMIT', (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    });
  }

  close() {
    this.db.close();
  }
}

module.exports = Database;