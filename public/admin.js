class AdminPanel {
    constructor() {
        this.configs = {};
        this.init();
    }

    init() {
        this.initTheme();
        this.bindEvents();
        this.loadConfigs();
        this.loadProjects();
    }

    initTheme() {
        // 从localStorage读取保存的主题，默认使用default主题
        const savedTheme = localStorage.getItem('app-theme') || 'default';
        this.setTheme(savedTheme);
        
        // 绑定主题切换按钮事件
        document.querySelectorAll('.theme-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const theme = btn.getAttribute('data-theme');
                this.setTheme(theme);
                localStorage.setItem('app-theme', theme);
                
                // 更新按钮状态
                document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
    }

    setTheme(theme) {
        // 移除所有主题类
        document.documentElement.removeAttribute('data-theme');
        
        // 应用新主题
        if (theme !== 'default') {
            document.documentElement.setAttribute('data-theme', theme);
        }
        
        // 更新按钮状态
        document.querySelectorAll('.theme-btn').forEach(btn => {
            btn.classList.remove('active');
            if (btn.getAttribute('data-theme') === theme) {
                btn.classList.add('active');
            }
        });
    }

    bindEvents() {
        // AI配置表单
        document.getElementById('aiConfigForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveAIConfig();
        });

        // 服务器配置表单
        document.getElementById('serverConfigForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveServerConfig();
        });



        // 标签切换事件
        document.querySelectorAll('button[data-bs-toggle="tab"]').forEach(tab => {
            tab.addEventListener('shown.bs.tab', (e) => {
                if (e.target.id === 'projects-tab') {
                    this.loadProjects();
                }
            });
        });
    }

    async loadConfigs() {
        try {
            const response = await fetch('/api/config');
            const result = await response.json();
            
            if (result.success) {
                result.data.forEach(config => {
                    this.configs[config.key] = config.value;
                });
                
                this.populateConfigForms();
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('加载配置失败:', error);
            this.showAlert('加载配置失败: ' + error.message, 'danger');
        }
    }

    populateConfigForms() {
        // AI配置
        document.getElementById('openaiApiKey').value = this.configs.openai_api_key || '';
        document.getElementById('openaiBaseUrl').value = this.configs.openai_base_url || 'https://api.openai.com/v1';
        document.getElementById('openaiModel').value = this.configs.openai_model || 'claude-4.5-sonnet';

        // 本地部署配置
        document.getElementById('deployPath').value = this.configs.deploy_path || '/workspace/projects';
        document.getElementById('portStart').value = this.configs.port_start || '1000';
        document.getElementById('maxProjects').value = this.configs.max_projects || '50';
        document.getElementById('autoCleanup').value = this.configs.auto_cleanup || 'false';




    }

    async saveAIConfig() {
        const configs = {
            'openai_api_key': document.getElementById('openaiApiKey').value,
            'openai_base_url': document.getElementById('openaiBaseUrl').value,
            'openai_model': document.getElementById('openaiModel').value
        };

        await this.saveConfigs(configs, 'AI配置保存成功');
    }

    async saveServerConfig() {
        const configs = {
            'deploy_path': document.getElementById('deployPath').value,
            'port_start': document.getElementById('portStart').value,
            'max_projects': document.getElementById('maxProjects').value,
            'auto_cleanup': document.getElementById('autoCleanup').value
        };

        await this.saveConfigs(configs, '本地部署配置保存成功');
    }





    async saveConfigs(configs, successMessage) {
        try {
            const promises = Object.entries(configs).map(([key, value]) => 
                this.saveConfig(key, value)
            );

            await Promise.all(promises);
            
            // 更新本地配置
            Object.assign(this.configs, configs);
            
            this.showAlert(successMessage, 'success');
        } catch (error) {
            console.error('保存配置失败:', error);
            this.showAlert('保存配置失败: ' + error.message, 'danger');
        }
    }

    async saveConfig(key, value) {
        const response = await fetch('/api/config', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ key, value })
        });

        const result = await response.json();
        
        if (!result.success) {
            throw new Error(result.error);
        }
    }

    async loadProjects() {
        const loadingElement = document.getElementById('projectsLoading');
        const tableBody = document.getElementById('projectsTableBody');
        
        loadingElement.classList.add('active');
        tableBody.innerHTML = '';

        try {
            const response = await fetch('/api/projects');
            const result = await response.json();
            
            if (result.success) {
                this.displayProjects(result.data);
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('加载项目失败:', error);
            this.showAlert('加载项目失败: ' + error.message, 'danger');
            tableBody.innerHTML = `
                <tr>
                    <td colspan="9" class="text-center text-danger">
                        加载失败: ${error.message}
                    </td>
                </tr>
            `;
        } finally {
            loadingElement.classList.remove('active');
        }
    }

    displayProjects(projects) {
        const tableBody = document.getElementById('projectsTableBody');
        const cardsContainer = document.getElementById('projectsCardsContainer');
        
        if (projects.length === 0) {
            // 桌面端空状态
            tableBody.innerHTML = `
                <tr>
                    <td colspan="9" class="text-center text-muted">
                        暂无项目
                    </td>
                </tr>
            `;
            
            // 移动端空状态
            cardsContainer.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-folder-open"></i>
                    <h5>暂无项目</h5>
                    <p>还没有创建任何项目</p>
                </div>
            `;
            
            return;
        }

        // 渲染桌面端表格
        tableBody.innerHTML = projects.map(project => `
            <tr>
                <td>${project.id}</td>
                <td>
                    <strong>${this.escapeHtml(project.name)}</strong>
                    ${project.description ? `<br><small class="text-muted">${this.escapeHtml(project.description)}</small>` : ''}
                </td>
                <td>
                    <span class="badge bg-info">${project.language}</span>
                </td>
                <td>${project.port || '-'}</td>
                <td>
                    ${project.port ? `<a href="http://localhost:${project.port}" target="_blank">localhost:${project.port}</a>` : '-'}
                </td>
                <td>
                    <span class="status-badge status-${project.status}">
                        ${this.getStatusText(project.status)}
                    </span>
                </td>
                <td>
                    <small>${new Date(project.created_at).toLocaleString()}</small>
                </td>
                <td>
                    <div class="btn-group btn-group-sm" role="group">
                        <button class="btn btn-outline-primary" onclick="adminPanel.viewProject(${project.id})" title="查看详情">
                            <i class="fas fa-eye"></i>
                        </button>
                        <button class="btn btn-outline-success" onclick="adminPanel.deployProject(${project.id})" title="部署" 
                                ${project.status !== 'generated' ? 'disabled' : ''}>
                            <i class="fas fa-rocket"></i>
                        </button>
                        <button class="btn btn-outline-info" onclick="adminPanel.viewLogs(${project.id})" title="查看日志">
                            <i class="fas fa-file-alt"></i>
                        </button>
                        <button class="btn btn-outline-danger" onclick="adminPanel.deleteProject(${project.id})" title="删除项目">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');

        // 渲染移动端卡片
        cardsContainer.innerHTML = projects.map(project => `
            <div class="project-card">
                <div class="project-card-header">
                    <div>
                        <h6 class="project-card-title">${this.escapeHtml(project.name)}</h6>
                        ${project.description ? `<small class="text-muted">${this.escapeHtml(project.description)}</small>` : ''}
                    </div>
                    <span class="project-card-id">#${project.id}</span>
                </div>
                
                <div class="project-card-info">
                    <div class="project-info-item">
                        <span class="project-info-label">语言</span>
                        <span class="project-info-value">
                            <span class="badge bg-info">${project.language}</span>
                        </span>
                    </div>
                    <div class="project-info-item">
                        <span class="project-info-label">端口</span>
                        <span class="project-info-value">${project.port || '-'}</span>
                    </div>
                    <div class="project-info-item">
                        <span class="project-info-label">访问地址</span>
                        <span class="project-info-value">
                            ${project.port ? 
                                `<a href="http://localhost:${project.port}" target="_blank" style="color: var(--primary-color);">localhost:${project.port}</a>` : 
                                '-'
                            }
                        </span>
                    </div>
                    <div class="project-info-item">
                        <span class="project-info-label">创建时间</span>
                        <span class="project-info-value">
                            <small>${new Date(project.created_at).toLocaleDateString()}</small>
                        </span>
                    </div>
                </div>
                
                <div class="project-card-status ${project.status}">
                    <i class="fas fa-circle" style="font-size: 8px;"></i>
                    ${this.getStatusText(project.status)}
                </div>
                
                <div class="project-card-actions">
                    <button class="btn btn-outline-primary btn-sm" onclick="adminPanel.viewProject(${project.id})">
                        <i class="fas fa-eye"></i> 详情
                    </button>
                    <button class="btn btn-outline-success btn-sm" onclick="adminPanel.deployProject(${project.id})" 
                            ${project.status !== 'generated' ? 'disabled' : ''}>
                        <i class="fas fa-rocket"></i> 部署
                    </button>
                    <button class="btn btn-outline-info btn-sm" onclick="adminPanel.viewLogs(${project.id})">
                        <i class="fas fa-file-alt"></i> 日志
                    </button>
                    <button class="btn btn-outline-danger btn-sm" onclick="adminPanel.deleteProject(${project.id})">
                        <i class="fas fa-trash"></i> 删除
                    </button>
                </div>
            </div>
        `).join('');

        // 初始化滑动功能
        this.initCarousel();
    }

    async viewProject(projectId) {
        try {
            const response = await fetch(`/api/projects/${projectId}`);
            const result = await response.json();
            
            if (result.success) {
                const project = result.data;
                const filesHtml = project.files ? project.files.map(file => 
                    `<li><strong>${file.filename}</strong> (${file.language})</li>`
                ).join('') : '<li>无文件</li>';

                const modalHtml = `
                    <div class="modal fade" id="projectModal" tabindex="-1">
                        <div class="modal-dialog modal-lg">
                            <div class="modal-content">
                                <div class="modal-header">
                                    <h5 class="modal-title">项目详情</h5>
                                    <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                                </div>
                                <div class="modal-body">
                                    <div class="row mb-3">
                                        <div class="col-md-6"><strong>ID:</strong> ${project.id}</div>
                                        <div class="col-md-6"><strong>名称:</strong> ${this.escapeHtml(project.name)}</div>
                                    </div>
                                    <div class="row mb-3">
                                        <div class="col-md-6"><strong>语言:</strong> ${project.language}</div>
                                        <div class="col-md-6"><strong>状态:</strong> ${this.getStatusText(project.status)}</div>
                                    </div>
                                    <div class="row mb-3">
                                        <div class="col-md-6"><strong>端口:</strong> ${project.port || '-'}</div>
                                        <div class="col-md-6"><strong>访问地址:</strong> ${project.port ? `localhost:${project.port}` : '-'}</div>
                                    </div>
                                    <div class="mb-3">
                                        <strong>描述:</strong><br>
                                        ${this.escapeHtml(project.description || '无描述')}
                                    </div>
                                    <div class="mb-3">
                                        <strong>文件列表:</strong>
                                        <ul>${filesHtml}</ul>
                                    </div>
                                    <div class="mb-3">
                                        <strong>创建时间:</strong> ${new Date(project.created_at).toLocaleString()}
                                    </div>
                                </div>
                                <div class="modal-footer">
                                    <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">关闭</button>
                                </div>
                            </div>
                        </div>
                    </div>
                `;

                // 移除现有模态框
                const existingModal = document.getElementById('projectModal');
                if (existingModal) {
                    existingModal.remove();
                }

                // 添加新模态框
                document.body.insertAdjacentHTML('beforeend', modalHtml);
                
                // 显示模态框
                const modal = new bootstrap.Modal(document.getElementById('projectModal'));
                modal.show();

                // 模态框关闭后移除DOM
                document.getElementById('projectModal').addEventListener('hidden.bs.modal', function() {
                    this.remove();
                });
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('查看项目失败:', error);
            this.showAlert('查看项目失败: ' + error.message, 'danger');
        }
    }

    async deployProject(projectId) {
        try {
            const response = await fetch(`/api/projects/${projectId}/deploy`, {
                method: 'POST'
            });

            const result = await response.json();
            
            if (result.success) {
                this.showAlert('部署已开始', 'success');
                // 5秒后刷新项目列表
                setTimeout(() => this.loadProjects(), 5000);
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('部署失败:', error);
            this.showAlert('部署失败: ' + error.message, 'danger');
        }
    }

    async viewLogs(projectId) {
        try {
            // 创建日志模态框
            const modalHtml = `
                <div class="modal fade" id="adminLogsModal" tabindex="-1">
                    <div class="modal-dialog modal-xl">
                        <div class="modal-content">
                            <div class="modal-header">
                                <h5 class="modal-title"><i class="fas fa-file-alt"></i> 项目日志</h5>
                                <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                            </div>
                            <div class="modal-body">
                                <div class="d-flex justify-content-between align-items-center mb-3">
                                    <div>
                                        <button class="btn btn-sm btn-outline-primary me-2" onclick="adminPanel.refreshLogs(${projectId})">
                                            <i class="fas fa-sync"></i> 刷新
                                        </button>
                                        <button class="btn btn-sm btn-outline-danger" onclick="adminPanel.clearLogs(${projectId})">
                                            <i class="fas fa-trash"></i> 清空日志
                                        </button>
                                    </div>
                                    <div class="form-check form-switch">
                                        <input class="form-check-input" type="checkbox" id="autoScrollLogs" checked>
                                        <label class="form-check-label" for="autoScrollLogs">自动滚动</label>
                                    </div>
                                </div>
                                <div id="adminLogsOutput" class="border rounded p-3 bg-dark text-light" 
                                     style="height: 500px; overflow-y: auto; font-family: monospace; font-size: 12px;">
                                    <div class="text-info">正在加载日志...</div>
                                </div>
                            </div>
                            <div class="modal-footer">
                                <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">关闭</button>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            // 移除现有模态框
            const existingModal = document.getElementById('adminLogsModal');
            if (existingModal) {
                existingModal.remove();
            }

            // 添加新模态框
            document.body.insertAdjacentHTML('beforeend', modalHtml);
            
            // 显示模态框
            const modal = new bootstrap.Modal(document.getElementById('adminLogsModal'));
            modal.show();

            // 加载日志
            this.loadProjectLogs(projectId);

            // 模态框关闭后移除DOM和清理事件源
            document.getElementById('adminLogsModal').addEventListener('hidden.bs.modal', function() {
                if (adminPanel.logEventSource) {
                    adminPanel.logEventSource.close();
                    adminPanel.logEventSource = null;
                }
                this.remove();
            });

        } catch (error) {
            console.error('查看日志失败:', error);
            this.showAlert('查看日志失败: ' + error.message, 'danger');
        }
    }

    // 加载项目日志
    loadProjectLogs(projectId) {
        try {
            const outputDiv = document.getElementById('adminLogsOutput');
            
            // 关闭之前的连接
            if (this.logEventSource) {
                this.logEventSource.close();
            }
            
            this.logEventSource = new EventSource(`/api/projects/${projectId}/logs-stream`);
            
            this.logEventSource.onmessage = (event) => {
                const data = JSON.parse(event.data);
                
                if (data.type === 'historical') {
                    // 显示历史日志
                    outputDiv.innerHTML = '';
                    if (data.logs.length === 0) {
                        outputDiv.innerHTML = '<div class="text-muted">暂无日志记录</div>';
                    } else {
                        data.logs.forEach(log => {
                            this.addAdminLogEntry(outputDiv, log);
                        });
                    }
                } else if (data.type === 'new_log') {
                    // 显示新日志
                    this.addAdminLogEntry(outputDiv, data.log);
                } else if (data.type === 'error') {
                    outputDiv.innerHTML += `<div class="text-danger">加载日志错误: ${data.error}</div>`;
                }
            };
            
            this.logEventSource.onerror = (error) => {
                console.error('日志EventSource错误:', error);
                outputDiv.innerHTML += `<div class="text-danger">日志连接错误</div>`;
            };
            
        } catch (error) {
            console.error('加载日志失败:', error);
            this.showAlert('加载日志失败: ' + error.message, 'danger');
        }
    }

    // 添加管理员日志条目
    addAdminLogEntry(outputDiv, log) {
        const timestamp = new Date(log.created_at).toLocaleString();
        const levelClass = {
            'info': 'text-info',
            'success': 'text-success',
            'warning': 'text-warning',
            'error': 'text-danger'
        }[log.level] || 'text-light';
        
        const logHtml = `
            <div class="${levelClass}">
                <span class="text-muted">[${timestamp}]</span> 
                <strong>${log.level.toUpperCase()}:</strong> 
                ${this.escapeHtml(log.message)}
            </div>
        `;
        
        outputDiv.innerHTML += logHtml;
        
        // 自动滚动到底部
        const autoScroll = document.getElementById('autoScrollLogs');
        if (autoScroll && autoScroll.checked) {
            outputDiv.scrollTop = outputDiv.scrollHeight;
        }
    }

    // 刷新日志
    refreshLogs(projectId) {
        this.loadProjectLogs(projectId);
    }

    // 清空日志
    async clearLogs(projectId) {
        try {
            const response = await fetch(`/api/projects/${projectId}/logs`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                this.showAlert('日志已清空', 'success');
                this.refreshLogs(projectId);
            } else {
                throw new Error('清空日志失败');
            }
        } catch (error) {
            console.error('清空日志失败:', error);
            this.showAlert('清空日志失败: ' + error.message, 'danger');
        }
    }

    // 删除项目
    async deleteProject(projectId) {
        if (!confirm('确定要删除这个项目吗？此操作不可撤销！')) {
            return;
        }

        try {
            const response = await fetch(`/api/projects/${projectId}`, {
                method: 'DELETE'
            });

            const result = await response.json();
            
            if (result.success) {
                this.showAlert('项目删除成功', 'success');
                this.loadProjects(); // 重新加载项目列表
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('删除项目失败:', error);
            this.showAlert('删除项目失败: ' + error.message, 'danger');
        }
    }

    getStatusText(status) {
        const statusMap = {
            'pending': '等待中',
            'generating': '生成中',
            'generated': '已生成',
            'deploying': '部署中',
            'deployed': '已部署',
            'error': '生成错误',
            'deployment_error': '部署错误'
        };
        return statusMap[status] || status;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    showAlert(message, type = 'info') {
        const alertContainer = document.getElementById('alertContainer');
        const alertId = 'alert-' + Date.now();
        
        const alertHtml = `
            <div id="${alertId}" class="alert alert-${type} alert-dismissible fade show" role="alert">
                <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'danger' ? 'exclamation-triangle' : 'info-circle'}"></i>
                ${message}
                <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
            </div>
        `;

        alertContainer.insertAdjacentHTML('beforeend', alertHtml);
        
        // 5秒后自动移除
        setTimeout(() => {
            const alertElement = document.getElementById(alertId);
            if (alertElement) {
                const alert = bootstrap.Alert.getInstance(alertElement);
                if (alert) {
                    alert.close();
                } else {
                    alertElement.remove();
                }
            }
        }, 5000);
    }

    // 初始化滑动功能
    initCarousel() {
        const wrapper = document.querySelector('.carousel-wrapper');
        if (!wrapper) return;

        let startX = 0;
        let scrollLeft = 0;
        let isDown = false;

        // 鼠标事件
        wrapper.addEventListener('mousedown', (e) => {
            isDown = true;
            startX = e.pageX - wrapper.offsetLeft;
            scrollLeft = wrapper.scrollLeft;
            wrapper.style.cursor = 'grabbing';
        });

        wrapper.addEventListener('mouseleave', () => {
            isDown = false;
            wrapper.style.cursor = 'grab';
        });

        wrapper.addEventListener('mouseup', () => {
            isDown = false;
            wrapper.style.cursor = 'grab';
        });

        wrapper.addEventListener('mousemove', (e) => {
            if (!isDown) return;
            e.preventDefault();
            const x = e.pageX - wrapper.offsetLeft;
            // 移除速度限制，直接使用原始滑动距离
            wrapper.scrollLeft = scrollLeft - (x - startX);
        });

        // 触摸事件
        wrapper.addEventListener('touchstart', (e) => {
            startX = e.touches[0].pageX - wrapper.offsetLeft;
            scrollLeft = wrapper.scrollLeft;
        });

        wrapper.addEventListener('touchmove', (e) => {
            const x = e.touches[0].pageX - wrapper.offsetLeft;
            // 移除速度限制，直接使用原始滑动距离
            wrapper.scrollLeft = scrollLeft - (x - startX);
        });
    }
}

// 初始化管理面板
const adminPanel = new AdminPanel();