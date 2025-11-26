class AppGenerator {
    constructor() {
        this.currentProject = null;
        this.ws = null;
        this.eventSources = new Set(); // 跟踪所有EventSource
        this.init();
    }

    init() {
        this.initTheme();
        this.bindEvents();
        this.initWebSocket();
        
        // 页面卸载时清理资源
        window.addEventListener('beforeunload', () => {
            this.cleanup();
        });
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

    cleanup() {
        // 关闭WebSocket
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        
        // 关闭所有EventSource
        this.eventSources.forEach(eventSource => {
            eventSource.close();
        });
        this.eventSources.clear();
    }

    bindEvents() {
        // 表单提交
        document.getElementById('generateForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.generateApp();
        });

        // 部署按钮
        document.getElementById('deployBtn').addEventListener('click', () => {
            this.deployApp();
        });

        // 重新生成文件按钮
        document.getElementById('regenerateFileBtn').addEventListener('click', () => {
            this.regenerateFile();
        });
    }

    initWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}`;
        
        this.ws = new WebSocket(wsUrl);
        
        this.ws.onopen = () => {
            console.log('WebSocket连接已建立');
            this.ws.send(JSON.stringify({ type: 'ping' }));
        };

        this.ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            this.handleWebSocketMessage(data);
        };

        this.ws.onclose = () => {
            console.log('WebSocket连接已关闭');
            // 5秒后重连
            setTimeout(() => this.initWebSocket(), 5000);
        };

        this.ws.onerror = (error) => {
            console.error('WebSocket错误:', error);
        };
    }

    handleWebSocketMessage(data) {
        switch (data.type) {
            case 'generation_complete':
                this.onGenerationComplete(data.data);
                break;
            case 'generation_error':
                this.onGenerationError(data.data);
                break;
            case 'files_updated':
                this.onFilesUpdated(data.data);
                break;
            case 'deployment_complete':
                this.onDeploymentComplete(data.data);
                break;
            case 'deployment_error':
                this.onDeploymentError(data.data);
                break;
            case 'pong':
                // 心跳响应
                break;
        }
    }

    async generateApp() {
        const appName = document.getElementById('appName').value;
        const language = document.getElementById('language').value;
        const description = document.getElementById('appDescription').value;

        if (!appName || !language || !description) {
            this.showToast('请填写所有必填字段', 'warning');
            return;
        }

        // 显示加载状态和进度
        document.getElementById('loadingSpinner').classList.add('active');
        document.getElementById('codeSection').classList.add('d-none');
        document.getElementById('projectInfo').classList.add('d-none');
        
        // 显示生成进度
        this.showGenerationProgress();

        try {
            // 创建项目
            const response = await fetch('/api/projects', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: appName,
                    description: description,
                    language: language,
                    prompt: description
                })
            });

            const result = await response.json();
            
            if (result.success) {
                this.currentProject = result.data;
                this.subscribeToProject(this.currentProject.id);
                this.updateProjectInfo();
                
                // 开始流式生成
                this.startStreamGeneration(this.currentProject.id);
                this.showToast('项目创建成功，AI正在生成代码...', 'info');
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('创建项目失败:', error);
            this.showToast('创建项目失败: ' + error.message, 'error');
            document.getElementById('loadingSpinner').classList.remove('active');
        }
    }

    subscribeToProject(projectId) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'subscribe',
                projectId: projectId
            }));
        }
    }

    updateProjectInfo() {
        if (!this.currentProject) return;

        document.getElementById('projectPort').textContent = this.currentProject.port;
        document.getElementById('projectDomain').textContent = this.currentProject.port ? `localhost:${this.currentProject.port}` : '-';
        document.getElementById('projectCreated').textContent = new Date(this.currentProject.created_at).toLocaleString();
        
        const statusElement = document.getElementById('projectStatus');
        statusElement.textContent = this.getStatusText(this.currentProject.status);
        statusElement.className = `status-badge status-${this.currentProject.status}`;
        
        document.getElementById('projectInfo').classList.remove('d-none');
    }

    onGenerationComplete(files) {
        document.getElementById('loadingSpinner').classList.remove('active');
        document.getElementById('codeSection').classList.remove('d-none');
        
        this.currentProject.status = 'generated';
        this.updateProjectInfo();
        this.displayFiles(files);
        this.showToast('代码生成完成！', 'success');
    }

    onGenerationError(error) {
        document.getElementById('loadingSpinner').classList.remove('active');
        this.currentProject.status = 'error';
        this.updateProjectInfo();
        this.showToast('代码生成失败: ' + error, 'error');
    }

    displayFiles(files) {
        const container = document.getElementById('filesContainer');
        container.innerHTML = '';

        files.forEach((file, index) => {
            const fileCard = this.createFileCard(file, index);
            container.appendChild(fileCard);
        });

        // 重新初始化代码高亮
        Prism.highlightAll();
    }

    createFileCard(file, index) {
        const card = document.createElement('div');
        card.className = 'file-card';
        card.innerHTML = `
            <div class="file-header">
                <div class="file-name">
                    <i class="fas fa-file-code"></i> ${file.filename}
                </div>
                <div class="file-actions">
                    <button class="btn-file-action" onclick="app.viewFile(${index})">
                        <i class="fas fa-eye"></i> 查看
                    </button>
                    <button class="btn-file-action" onclick="app.regenerateSingleFile('${file.filename}')">
                        <i class="fas fa-redo"></i> 重生成
                    </button>
                </div>
            </div>
            <div class="code-container">
                <pre><code class="language-${this.getLanguageClass(file.language)}">${this.escapeHtml(file.content)}</code></pre>
            </div>
        `;
        return card;
    }

    viewFile(index) {
        if (!this.currentProject || !this.currentProject.files) return;
        
        const file = this.currentProject.files[index];
        const modal = new bootstrap.Modal(document.getElementById('fileModal'));
        
        document.getElementById('fileModalTitle').textContent = `查看文件: ${file.filename}`;
        document.getElementById('fileModalCode').innerHTML = this.escapeHtml(file.content);
        document.getElementById('fileModalCode').className = `language-${this.getLanguageClass(file.language)}`;
        
        modal.show();
        
        // 重新高亮代码
        Prism.highlightElement(document.getElementById('fileModalCode'));
        
        // 保存当前文件信息用于重新生成
        this.currentFileIndex = index;
    }

    async regenerateSingleFile(filename) {
        if (!this.currentProject) return;

        try {
            this.showToast('正在重新生成文件...', 'info');
            
            const response = await fetch(`/api/projects/${this.currentProject.id}/regenerate/${filename}`, {
                method: 'POST'
            });

            const result = await response.json();
            
            if (result.success) {
                this.showToast('文件重新生成成功', 'success');
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('重新生成文件失败:', error);
            this.showToast('重新生成文件失败: ' + error.message, 'error');
        }
    }

    async regenerateFile() {
        if (!this.currentProject || this.currentFileIndex === undefined) return;

        const file = this.currentProject.files[this.currentFileIndex];
        await this.regenerateSingleFile(file.filename);
        
        // 关闭模态框
        bootstrap.Modal.getInstance(document.getElementById('fileModal')).hide();
    }

    async regenerateAllFiles() {
        if (!this.currentProject) return;

        try {
            this.showToast('正在重新生成所有文件...', 'info');
            
            const response = await fetch(`/api/projects/${this.currentProject.id}/regenerate`, {
                method: 'POST'
            });

            const result = await response.json();
            
            if (result.success) {
                this.showToast('所有文件重新生成成功', 'success');
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('重新生成所有文件失败:', error);
            this.showToast('重新生成所有文件失败: ' + error.message, 'error');
        }
    }

    onFilesUpdated(files) {
        if (this.currentProject) {
            this.currentProject.files = files;
            this.displayFiles(files);
        }
    }

    async deployApp() {
        if (!this.currentProject) return;

        if (this.currentProject.status !== 'generated') {
            this.showToast('请等待代码生成完成后再部署', 'warning');
            return;
        }

        try {
            this.showToast('开始部署应用...', 'info');
            this.currentProject.status = 'deploying';
            this.updateProjectInfo();
            
            const response = await fetch(`/api/projects/${this.currentProject.id}/deploy`, {
                method: 'POST'
            });

            const result = await response.json();
            
            if (result.success) {
                this.showToast('部署已开始，请稍候...', 'info');
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            console.error('部署失败:', error);
            this.showToast('部署失败: ' + error.message, 'error');
            this.currentProject.status = 'generated';
            this.updateProjectInfo();
        }
    }

    onDeploymentComplete(data) {
        this.currentProject.status = 'deployed';
        this.updateProjectInfo();
        this.showToast('应用部署成功！', 'success');
        
        // 显示访问链接
        setTimeout(() => {
            if (this.currentProject && this.currentProject.port) {
                this.showToast(`应用已部署，访问地址: http://localhost:${this.currentProject.port}`, 'success');
            }
        }, 2000);
    }

    onDeploymentError(error) {
        this.currentProject.status = 'deployment_error';
        this.updateProjectInfo();
        this.showToast('部署失败: ' + error, 'error');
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

    getLanguageClass(language) {
        const languageMap = {
            'javascript': 'javascript',
            'js': 'javascript',
            'python': 'python',
            'py': 'python',
            'json': 'json',
            'html': 'html',
            'css': 'css'
        };
        return languageMap[language] || 'javascript';
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    showToast(message, type = 'info') {
        // 创建toast容器（如果不存在）
        let toastContainer = document.getElementById('toastContainer');
        if (!toastContainer) {
            toastContainer = document.createElement('div');
            toastContainer.id = 'toastContainer';
            toastContainer.style.cssText = 'position: fixed; top: 20px; right: 20px; z-index: 9999;';
            document.body.appendChild(toastContainer);
        }

        const toastId = 'toast-' + Date.now();
        const toastHtml = `
            <div id="${toastId}" class="toast align-items-center text-white bg-${type === 'error' ? 'danger' : type === 'success' ? 'success' : type === 'warning' ? 'warning' : 'info'} border-0" role="alert">
                <div class="d-flex">
                    <div class="toast-body">
                        ${message}
                    </div>
                    <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
                </div>
            </div>
        `;

        toastContainer.insertAdjacentHTML('beforeend', toastHtml);
        
        const toastElement = document.getElementById(toastId);
        const toast = new bootstrap.Toast(toastElement, {
            autohide: true,
            delay: 5000
        });
        
        toast.show();
        
        toastElement.addEventListener('hidden.bs.toast', () => {
            toastElement.remove();
        });
    }

    // 显示生成进度
    showGenerationProgress() {
        const progressHtml = `
            <div class="card mb-4 border-0 shadow-lg" id="generationProgress">
                <div class="card-header bg-gradient text-white" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);">
                    <h5 class="mb-0">
                        <i class="fas fa-cogs fa-spin me-2"></i> 
                        AI正在生成应用...
                        <span class="badge bg-light text-dark ms-2" id="generationStatus">连接中</span>
                    </h5>
                </div>
                <div class="card-body bg-light">
                    <div class="progress mb-3" style="height: 8px;">
                        <div class="progress-bar progress-bar-striped progress-bar-animated bg-gradient" 
                             role="progressbar" style="width: 100%; background: linear-gradient(90deg, #667eea, #764ba2);"></div>
                    </div>
                    <div id="generationOutput" class="border rounded-3 p-3 bg-dark text-light" 
                         style="height: 350px; overflow-y: auto; font-family: 'Courier New', monospace; font-size: 13px; line-height: 1.4;">
                        <div class="generation-log-entry">
                            <span class="text-muted">[${new Date().toLocaleTimeString()}]</span>
                            <span class="text-info ms-2"><i class="fas fa-plug"></i> 正在连接AI服务...</span>
                        </div>
                    </div>
                    <div class="mt-3 d-flex justify-content-between align-items-center">
                        <small class="text-muted">
                            <i class="fas fa-info-circle"></i> 
                            AI正在根据您的需求生成完整的应用程序，请稍候...
                        </small>
                        <button class="btn btn-sm btn-outline-secondary" onclick="app.toggleAutoScroll()" id="autoScrollBtn">
                            <i class="fas fa-arrow-down"></i> 自动滚动
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        // 插入到加载区域后面
        const loadingSpinner = document.getElementById('loadingSpinner');
        loadingSpinner.insertAdjacentHTML('afterend', progressHtml);
        
        // 初始化自动滚动状态
        this.autoScroll = true;
    }

    // 开始流式生成
    async startStreamGeneration(projectId) {
        let eventSource = null;
        let scrollThrottle = false;
        
        try {
            eventSource = new EventSource(`/api/projects/${projectId}/generate-stream`);
            this.eventSources.add(eventSource); // 跟踪EventSource
            const outputDiv = document.getElementById('generationOutput');
            const statusElement = document.getElementById('generationStatus');
            
            // 更新状态
            statusElement.textContent = '生成中';
            statusElement.className = 'badge bg-success text-white ms-2';
            
            // 添加连接成功日志
            this.addGenerationLog(outputDiv, 'success', '已连接到AI服务，开始生成代码...', 'fa-check-circle');
            
            eventSource.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    
                    if (data.type === 'progress') {
                        // 显示实时生成内容
                        this.addGenerationLog(outputDiv, 'light', this.escapeHtml(data.content), 'fa-code');
                        
                        // 节流自动滚动，避免频繁操作
                        if (this.autoScroll && !scrollThrottle) {
                            scrollThrottle = true;
                            requestAnimationFrame(() => {
                                outputDiv.scrollTop = outputDiv.scrollHeight;
                                scrollThrottle = false;
                            });
                        }
                    } else if (data.type === 'complete') {
                        // 生成完成
                        statusElement.textContent = '完成';
                        statusElement.className = 'badge bg-primary text-white ms-2';
                        
                        this.addGenerationLog(outputDiv, 'success', '代码生成完成！正在解析文件...', 'fa-check-circle');
                        
                        // 显示文件信息
                        if (data.files && data.files.length > 0) {
                            this.addGenerationLog(outputDiv, 'info', `共生成 ${data.files.length} 个文件: ${data.files.map(f => f.filename).join(', ')}`, 'fa-file-code');
                        }
                        
                        // 隐藏进度条
                        setTimeout(() => {
                            const progressElement = document.getElementById('generationProgress');
                            if (progressElement) {
                                progressElement.remove();
                            }
                            this.onGenerationComplete(data.files);
                        }, 3000);
                        
                        if (eventSource) {
                            this.eventSources.delete(eventSource);
                            eventSource.close();
                            eventSource = null;
                        }
                    } else if (data.type === 'error') {
                        // 生成错误
                        statusElement.textContent = '错误';
                        statusElement.className = 'badge bg-danger text-white ms-2';
                        
                        this.addGenerationLog(outputDiv, 'danger', `生成失败: ${data.error}`, 'fa-exclamation-triangle');
                        if (eventSource) {
                            this.eventSources.delete(eventSource);
                            eventSource.close();
                            eventSource = null;
                        }
                    }
                } catch (parseError) {
                    console.error('解析EventSource数据失败:', parseError);
                    this.addGenerationLog(outputDiv, 'danger', '数据解析错误', 'fa-exclamation-triangle');
                }
            };
            
            eventSource.onerror = (error) => {
                console.error('EventSource错误:', error);
                statusElement.textContent = '连接失败';
                statusElement.className = 'badge bg-danger text-white ms-2';
                
                this.addGenerationLog(outputDiv, 'danger', '连接AI服务失败，请检查网络连接或联系管理员', 'fa-exclamation-triangle');
                
                if (eventSource) {
                    eventSource.close();
                    eventSource = null;
                }
            };
            
        } catch (error) {
            console.error('流式生成失败:', error);
            this.showToast('流式生成失败: ' + error.message, 'danger');
            
            // 确保清理EventSource
            if (eventSource) {
                eventSource.close();
                eventSource = null;
            }
        }
    }

    // 添加生成日志条目
    addGenerationLog(outputDiv, type, message, icon = 'fa-info-circle') {
        const timestamp = new Date().toLocaleTimeString();
        const colorClass = {
            'success': 'text-success',
            'danger': 'text-danger', 
            'warning': 'text-warning',
            'info': 'text-info',
            'light': 'text-light'
        }[type] || 'text-light';
        
        const logEntry = document.createElement('div');
        logEntry.className = 'generation-log-entry mb-1';
        logEntry.innerHTML = `
            <span class="text-muted">[${timestamp}]</span>
            <span class="${colorClass} ms-2">
                <i class="fas ${icon}"></i> ${message}
            </span>
        `;
        
        outputDiv.appendChild(logEntry);
        
        // 限制日志条目数量，防止内存泄漏
        const maxEntries = 100;
        const entries = outputDiv.children;
        if (entries.length > maxEntries) {
            outputDiv.removeChild(entries[0]);
        }
    }

    // 切换自动滚动
    toggleAutoScroll() {
        this.autoScroll = !this.autoScroll;
        const btn = document.getElementById('autoScrollBtn');
        if (this.autoScroll) {
            btn.innerHTML = '<i class="fas fa-arrow-down"></i> 自动滚动';
            btn.className = 'btn btn-sm btn-outline-secondary';
        } else {
            btn.innerHTML = '<i class="fas fa-pause"></i> 已暂停';
            btn.className = 'btn btn-sm btn-outline-warning';
        }
    }

    // 显示项目日志
    showProjectLogs(projectId) {
        // 创建日志模态框
        const modalHtml = `
            <div class="modal fade" id="logsModal" tabindex="-1">
                <div class="modal-dialog modal-lg">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title"><i class="fas fa-file-alt"></i> 项目日志</h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <h6>实时日志</h6>
                                <button class="btn btn-sm btn-outline-danger" onclick="appGenerator.clearLogs()">
                                    <i class="fas fa-trash"></i> 清空日志
                                </button>
                            </div>
                            <div id="logsOutput" class="border rounded p-3 bg-dark text-light" 
                                 style="height: 400px; overflow-y: auto; font-family: monospace; font-size: 12px;">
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
        const existingModal = document.getElementById('logsModal');
        if (existingModal) {
            existingModal.remove();
        }

        // 添加新模态框
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        
        // 显示模态框
        const modal = new bootstrap.Modal(document.getElementById('logsModal'));
        modal.show();

        // 加载日志
        this.loadProjectLogs(projectId);

        // 模态框关闭后移除DOM
        document.getElementById('logsModal').addEventListener('hidden.bs.modal', function() {
            this.remove();
        });
    }

    // 加载项目日志
    async loadProjectLogs(projectId) {
        let eventSource = null;
        
        try {
            eventSource = new EventSource(`/api/projects/${projectId}/logs-stream`);
            this.eventSources.add(eventSource); // 跟踪EventSource
            const outputDiv = document.getElementById('logsOutput');
            
            eventSource.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    
                    if (data.type === 'historical') {
                        // 显示历史日志
                        outputDiv.innerHTML = '';
                        data.logs.forEach(log => {
                            this.addLogEntry(outputDiv, log);
                        });
                    } else if (data.type === 'new_log') {
                        // 显示新日志
                        this.addLogEntry(outputDiv, data.log);
                    } else if (data.type === 'error') {
                        const errorEntry = document.createElement('div');
                        errorEntry.className = 'text-danger';
                        errorEntry.textContent = `加载日志错误: ${data.error}`;
                        outputDiv.appendChild(errorEntry);
                        
                        if (eventSource) {
                            this.eventSources.delete(eventSource);
                            eventSource.close();
                            eventSource = null;
                        }
                    }
                } catch (parseError) {
                    console.error('解析日志数据失败:', parseError);
                    const errorEntry = document.createElement('div');
                    errorEntry.className = 'text-danger';
                    errorEntry.textContent = '日志数据解析错误';
                    outputDiv.appendChild(errorEntry);
                }
            };
            
            eventSource.onerror = (error) => {
                console.error('日志EventSource错误:', error);
                const errorEntry = document.createElement('div');
                errorEntry.className = 'text-danger';
                errorEntry.textContent = '日志连接错误';
                outputDiv.appendChild(errorEntry);
                
                if (eventSource) {
                    eventSource.close();
                    eventSource = null;
                }
            };
            
        } catch (error) {
            console.error('加载日志失败:', error);
            this.showToast('加载日志失败: ' + error.message, 'danger');
            
            // 确保清理EventSource
            if (eventSource) {
                eventSource.close();
                eventSource = null;
            }
        }
    }

    // 添加日志条目
    addLogEntry(outputDiv, log) {
        const timestamp = new Date(log.created_at).toLocaleString();
        const levelClass = {
            'info': 'text-info',
            'success': 'text-success',
            'warning': 'text-warning',
            'error': 'text-danger'
        }[log.level] || 'text-light';
        
        const logEntry = document.createElement('div');
        logEntry.className = levelClass;
        logEntry.innerHTML = `
            <span class="text-muted">[${timestamp}]</span> 
            <strong>${log.level.toUpperCase()}:</strong> 
            ${this.escapeHtml(log.message)}
        `;
        
        outputDiv.appendChild(logEntry);
        
        // 限制日志条目数量，防止内存泄漏
        const maxEntries = 200;
        const entries = outputDiv.children;
        if (entries.length > maxEntries) {
            outputDiv.removeChild(entries[0]);
        }
        
        // 使用requestAnimationFrame优化滚动性能
        requestAnimationFrame(() => {
            outputDiv.scrollTop = outputDiv.scrollHeight;
        });
    }

    // 清空日志
    async clearLogs() {
        if (!this.currentProject) return;
        
        try {
            const response = await fetch(`/api/projects/${this.currentProject.id}/logs`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                document.getElementById('logsOutput').innerHTML = '<div class="text-info">日志已清空</div>';
                this.showToast('日志已清空', 'success');
            }
        } catch (error) {
            console.error('清空日志失败:', error);
            this.showToast('清空日志失败: ' + error.message, 'danger');
        }
    }

    // HTML转义
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// 初始化应用
const app = new AppGenerator();