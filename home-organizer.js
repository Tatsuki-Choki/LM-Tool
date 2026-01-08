/**
 * NotebookLM Pro Tree - Home Organizer V2.3.1 (Sidebar Edition)
 * Adds folder organization via a sidebar panel
 *
 * Features:
 * - Left-edge toggle tab (works on all NotebookLM pages)
 * - Resizable sidebar (default 250px width)
 * - Folder tree with notebooks
 * - Drag & drop within sidebar
 * - Search/filter functionality
 * - Folder color customization (soft preset colors)
 * - Move to folder icon on each notebook
 * - Draggable tab position
 *
 * Design: Cormorant Garamond + Noto Sans JP, Clean White/Gray theme
 *
 * V2.3.1 Changes:
 * - Fixed: 3-dot menu position (now appears near click location)
 * - Fixed: Native item 3-dot buttons not responding
 * - Fixed: Sidebar container layout interference
 *
 * V2.3 Changes:
 * - Fixed: Angular Material overlay z-index to ensure 3-dot menu works
 *
 * Performance Optimizations:
 * - DocumentFragment for batch DOM operations
 * - requestAnimationFrame for smooth rendering
 * - GPU-accelerated CSS animations (will-change, translateZ)
 * - Non-blocking font loading
 * - Debounced search input
 */

(function() {
    'use strict';

    // --- CONFIGURATION ---
    const DEBUG = false;  // Disable logging for production
    const INIT_DELAY_MS = 300;  // Faster initialization
    const SCAN_RETRY_MS = 200;  // Faster retry
    const MAX_SCAN_RETRIES = 8;
    const DEBOUNCE_MS = 150;  // More responsive search
    const DEFAULT_SIDEBAR_WIDTH_PX = 250;  // Fixed pixel width
    const MIN_SIDEBAR_WIDTH_PX = 200;
    const MAX_SIDEBAR_WIDTH_PX = 600;
    const ANIMATION_DURATION_MS = 200;  // Faster animations

    // --- LOCALIZATION ---
    const L = {
        sidebarTitle: 'LM-Tool',
        createFolder: '新しいフォルダを作成',
        folderName: 'フォルダ名を入力',
        rename: '名前を変更',
        delete: '削除',
        deleteFolder: 'このフォルダを削除しますか？',
        search: 'ノートブックを検索...',
        uncategorized: '未分類',
        allNotebooks: 'すべてのノートブック',
        noNotebooks: 'ノートブックがありません',
        loading: '読み込み中...',
        refresh: '更新',
        collapse: 'すべて折りたたむ',
        expand: 'すべて展開',
        changeColor: '色を変更'
    };

    // --- FOLDER COLORS (Soft, muted tones) ---
    const FOLDER_COLORS = [
        { id: 'default', color: '#6B6B6B', name: 'デフォルト' },
        { id: 'rose', color: '#D4A5A5', name: 'ローズ' },
        { id: 'peach', color: '#E5C4A1', name: 'ピーチ' },
        { id: 'sand', color: '#D4C5A9', name: 'サンド' },
        { id: 'sage', color: '#A8C4A2', name: 'セージ' },
        { id: 'sky', color: '#A5C4D4', name: 'スカイ' },
        { id: 'lavender', color: '#B8A9C4', name: 'ラベンダー' },
        { id: 'stone', color: '#B5B5B5', name: 'ストーン' }
    ];

    // --- STATE ---
    let state = {
        folders: {},      // { id: { id, name, order, isOpen } }
        mappings: {},     // { notebookId: folderId }
        notebooks: [],    // [{ id, title, url }]
        sidebarOpen: false,
        sidebarWidth: DEFAULT_SIDEBAR_WIDTH_PX,  // Stored in pixels
        tabPosition: 30,  // Tab vertical position in percentage (default 30%)
        isInitialized: false,
        searchQuery: ''
    };

    // --- UTILITY FUNCTIONS ---
    function log(...args) {
        if (DEBUG) console.log('[Home Organizer]', ...args);
    }

    function generateId() {
        return Math.random().toString(36).substring(2, 10);
    }

    function debounce(fn, delay) {
        let timer;
        return (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn(...args), delay);
        };
    }

    // --- PAGE DETECTION ---
    function isNotebookLMPage() {
        // Show sidebar on all NotebookLM pages (home and notebook detail)
        return window.location.hostname === 'notebooklm.google.com';
    }

    function isHomePage() {
        const path = window.location.pathname;
        return path === '/' || path === '' || !path.includes('/notebook/');
    }

    // --- STORAGE ---
    const STORAGE_KEY = 'notebooklm-home-organizer-v2';

    async function loadState() {
        try {
            const result = await chrome.storage.local.get(STORAGE_KEY);
            if (result[STORAGE_KEY]) {
                const saved = result[STORAGE_KEY];
                state.folders = saved.folders || {};
                state.mappings = saved.mappings || {};
                state.sidebarWidth = saved.sidebarWidth || DEFAULT_SIDEBAR_WIDTH_PX;
                state.tabPosition = saved.tabPosition || 30;
                state.notebooks = saved.notebooks || [];
                log('State loaded:', state);
            }
        } catch (e) {
            log('Load state error:', e);
        }
    }

    async function saveState() {
        try {
            await chrome.storage.local.set({
                [STORAGE_KEY]: {
                    folders: state.folders,
                    mappings: state.mappings,
                    sidebarWidth: state.sidebarWidth,
                    tabPosition: state.tabPosition,
                    notebooks: state.notebooks
                }
            });
            log('State saved');
        } catch (e) {
            log('Save state error:', e);
        }
    }

    // --- NOTEBOOK DETECTION ---
    function scanNotebooks(retryCount = 0) {
        // Only scan on home page where project-button elements exist
        if (!isHomePage()) {
            log('Not on home page, using cached notebooks');
            return state.notebooks;
        }

        const notebooks = [];

        // Find all project-button elements
        const cards = document.querySelectorAll('project-button');
        log(`Found ${cards.length} project-button elements`);

        cards.forEach(card => {
            let id = null;
            let title = 'Untitled';

            // Method 1: Extract ID from aria-labelledby attribute
            // Format: "project-{UUID}-title"
            const ariaLabelledBy = card.getAttribute('aria-labelledby');
            if (ariaLabelledBy) {
                const match = ariaLabelledBy.match(/project-([a-f0-9-]+)-title/);
                if (match) {
                    id = match[1];
                }
            }

            // Method 2: Try mat-card inside
            if (!id) {
                const matCard = card.querySelector('mat-card');
                if (matCard) {
                    const cardAriaLabel = matCard.getAttribute('aria-labelledby');
                    if (cardAriaLabel) {
                        const match = cardAriaLabel.match(/project-([a-f0-9-]+)-title/);
                        if (match) {
                            id = match[1];
                        }
                    }
                }
            }

            // Method 3: Look for any element with id containing the pattern
            if (!id) {
                const titleEl = card.querySelector('[id*="project-"][id$="-title"]');
                if (titleEl && titleEl.id) {
                    const match = titleEl.id.match(/project-([a-f0-9-]+)-title/);
                    if (match) {
                        id = match[1];
                    }
                }
            }

            if (!id) {
                log('Could not extract notebook ID from card');
                return;
            }

            // Get title from various selectors
            const titleSelectors = [
                '.project-button-title',
                '[class*="project-button-title"]',
                'editable-project-title',
                '.mat-mdc-card-title',
                '[id$="-title"]'
            ];

            for (const sel of titleSelectors) {
                const titleEl = card.querySelector(sel);
                if (titleEl && titleEl.textContent?.trim()) {
                    title = titleEl.textContent.trim();
                    break;
                }
            }

            // Build URL
            const url = `https://notebooklm.google.com/notebook/${id}`;

            // Avoid duplicates
            if (!notebooks.some(nb => nb.id === id)) {
                notebooks.push({ id, title, url });
            }
        });

        log(`Scanned ${notebooks.length} notebooks`);

        // If no notebooks found and retries remaining, try again
        if (notebooks.length === 0 && retryCount < MAX_SCAN_RETRIES) {
            log(`No notebooks found, retrying (${retryCount + 1}/${MAX_SCAN_RETRIES})...`);
            setTimeout(() => {
                scanNotebooks(retryCount + 1);
                renderFolderTree();
            }, SCAN_RETRY_MS);
            return state.notebooks;
        }

        // Update state and save to storage
        if (notebooks.length > 0) {
            state.notebooks = notebooks;
            saveState();  // Persist notebooks for detail pages
        }

        return notebooks;
    }

    // --- SIDEBAR UI ---
    function createSidebar() {
        // Remove existing sidebar if any
        const existing = document.getElementById('ho-sidebar-container');
        if (existing) existing.remove();

        // Create container
        const container = document.createElement('div');
        container.id = 'ho-sidebar-container';
        container.innerHTML = `
            <div id="ho-sidebar-tab" title="${L.sidebarTitle}">
                <svg viewBox="0 0 24 24" width="18" height="18">
                    <path fill="currentColor" d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V6h5.17l2 2H20v10z"/>
                </svg>
            </div>
            <div id="ho-sidebar" class="ho-closed">
                <div id="ho-sidebar-header">
                    <h3>${L.sidebarTitle}</h3>
                    <div id="ho-header-actions">
                        <button id="ho-refresh-btn" title="${L.refresh}">
                            <svg viewBox="0 0 24 24" width="14" height="14">
                                <path fill="currentColor" d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/>
                            </svg>
                        </button>
                        <button id="ho-close-btn" title="閉じる">
                            <svg viewBox="0 0 24 24" width="14" height="14">
                                <path fill="currentColor" d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
                            </svg>
                        </button>
                    </div>
                </div>
                <div id="ho-search-area">
                    <input type="text" id="ho-search-input" placeholder="${L.search}" />
                </div>
                <div id="ho-toolbar">
                    <button id="ho-add-folder-btn" title="${L.createFolder}">
                        <svg viewBox="0 0 24 24" width="14" height="14">
                            <path fill="currentColor" d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-1 8h-3v3h-2v-3h-3v-2h3V9h2v3h3v2z"/>
                        </svg>
                        <span>${L.createFolder}</span>
                    </button>
                </div>
                <div id="ho-folder-tree"></div>
                <div id="ho-resize-handle"></div>
            </div>
        `;

        document.body.appendChild(container);

        // Set initial width (in pixels)
        const sidebar = container.querySelector('#ho-sidebar');
        sidebar.style.width = `${state.sidebarWidth}px`;

        // Set initial tab position
        const tab = container.querySelector('#ho-sidebar-tab');
        tab.style.top = `${state.tabPosition}%`;

        // Event listeners
        setupSidebarEvents(container);

        return container;
    }

    function setupSidebarEvents(container) {
        const tab = container.querySelector('#ho-sidebar-tab');
        const sidebar = container.querySelector('#ho-sidebar');
        const closeBtn = container.querySelector('#ho-close-btn');
        const refreshBtn = container.querySelector('#ho-refresh-btn');
        const addFolderBtn = container.querySelector('#ho-add-folder-btn');
        const searchInput = container.querySelector('#ho-search-input');
        const resizeHandle = container.querySelector('#ho-resize-handle');

        // Toggle sidebar (only on click, not drag)
        let isDraggingTab = false;
        let tabDragStartY = 0;
        let tabStartPosition = 0;

        tab.onmousedown = (e) => {
            isDraggingTab = true;
            tabDragStartY = e.clientY;
            tabStartPosition = state.tabPosition;
            document.body.style.cursor = 'ns-resize';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        };

        document.addEventListener('mousemove', (e) => {
            if (!isDraggingTab) return;

            const diff = e.clientY - tabDragStartY;
            const diffPercent = (diff / window.innerHeight) * 100;
            let newPosition = tabStartPosition + diffPercent;

            // Constrain to 5% - 95%
            newPosition = Math.max(5, Math.min(95, newPosition));

            state.tabPosition = newPosition;
            tab.style.top = `${newPosition}%`;
        });

        document.addEventListener('mouseup', (e) => {
            if (isDraggingTab) {
                const moved = Math.abs(e.clientY - tabDragStartY) > 5;
                isDraggingTab = false;
                document.body.style.cursor = '';
                document.body.style.userSelect = '';

                if (moved) {
                    saveState();
                } else {
                    // Click without drag - toggle sidebar
                    toggleSidebar(true);
                }
            }
        });

        closeBtn.onclick = () => toggleSidebar(false);

        // Refresh notebooks
        refreshBtn.onclick = () => {
            scanNotebooks();
            renderFolderTree();
        };

        // Add folder
        addFolderBtn.onclick = () => showCreateFolderModal();

        // Search
        searchInput.oninput = debounce((e) => {
            state.searchQuery = e.target.value.toLowerCase().trim();
            renderFolderTree();
        }, DEBOUNCE_MS);

        // Resize handle
        setupResize(sidebar, resizeHandle);
    }

    function toggleSidebar(open) {
        const sidebar = document.querySelector('#ho-sidebar');
        const tab = document.querySelector('#ho-sidebar-tab');
        const tree = document.querySelector('#ho-folder-tree');

        if (open === undefined) {
            open = !state.sidebarOpen;
        }

        state.sidebarOpen = open;

        if (open) {
            sidebar.classList.remove('ho-closed');
            sidebar.classList.add('ho-open');
            tab.classList.add('ho-hidden');

            // Show loading state only if no cached notebooks
            if (tree && state.notebooks.length === 0 && isHomePage()) {
                tree.innerHTML = `<div class="ho-loading">${L.loading}</div>`;
            }

            // Scan asynchronously for smoother animation
            requestAnimationFrame(() => {
                scanNotebooks();
                renderFolderTree();
            });
        } else {
            sidebar.classList.remove('ho-open');
            sidebar.classList.add('ho-closed');
            tab.classList.remove('ho-hidden');
        }
    }

    function setupResize(sidebar, handle) {
        let isResizing = false;
        let startX, startWidth;

        handle.onmousedown = (e) => {
            isResizing = true;
            startX = e.clientX;
            startWidth = sidebar.offsetWidth;
            document.body.style.cursor = 'ew-resize';
            document.body.style.userSelect = 'none';
        };

        document.onmousemove = (e) => {
            if (!isResizing) return;

            const diff = e.clientX - startX;
            const newWidth = startWidth + diff;

            // Constrain to min/max pixel values
            if (newWidth >= MIN_SIDEBAR_WIDTH_PX && newWidth <= MAX_SIDEBAR_WIDTH_PX) {
                sidebar.style.width = `${newWidth}px`;
                state.sidebarWidth = newWidth;
            }
        };

        document.onmouseup = () => {
            if (isResizing) {
                isResizing = false;
                document.body.style.cursor = '';
                document.body.style.userSelect = '';
                saveState();
            }
        };
    }

    // --- FOLDER TREE RENDERING (Optimized with DocumentFragment) ---
    function renderFolderTree() {
        const tree = document.querySelector('#ho-folder-tree');
        if (!tree) return;

        // Use DocumentFragment for batch DOM operations
        const fragment = document.createDocumentFragment();

        // Get sorted folders
        const folders = Object.values(state.folders)
            .sort((a, b) => (a.order || 0) - (b.order || 0));

        // Render each folder
        folders.forEach(folder => {
            const folderEl = createFolderElement(folder);
            fragment.appendChild(folderEl);
        });

        // Render uncategorized section
        const uncategorizedEl = createUncategorizedSection();
        fragment.appendChild(uncategorizedEl);

        // Single DOM update
        tree.innerHTML = '';
        tree.appendChild(fragment);

        // Setup drag and drop (defer to next frame for smoother rendering)
        requestAnimationFrame(() => setupDragAndDrop());
    }

    function getFolderColor(folder) {
        const colorId = folder.colorId || 'default';
        const colorObj = FOLDER_COLORS.find(c => c.id === colorId) || FOLDER_COLORS[0];
        return colorObj.color;
    }

    function getFolderIconSvg(color) {
        return `<svg class="ho-folder-icon-svg" viewBox="0 0 24 24" width="18" height="18">
            <path fill="${color}" d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V6h5.17l2 2H20v10z"/>
        </svg>`;
    }

    function createFolderElement(folder) {
        const div = document.createElement('div');
        div.className = 'ho-folder';
        div.dataset.folderId = folder.id;

        const isOpen = folder.isOpen !== false;
        const notebooksInFolder = getNotebooksInFolder(folder.id);
        const filteredNotebooks = filterNotebooks(notebooksInFolder);
        const folderColor = getFolderColor(folder);

        div.innerHTML = `
            <div class="ho-folder-header" draggable="true">
                <span class="ho-folder-arrow ${isOpen ? 'open' : ''}">▶</span>
                <span class="ho-folder-icon">${getFolderIconSvg(folderColor)}</span>
                <span class="ho-folder-name">${escapeHtml(folder.name)}</span>
                <span class="ho-folder-count">${notebooksInFolder.length}</span>
                <div class="ho-folder-actions">
                    <button class="ho-btn-icon ho-color-btn" title="${L.changeColor}">
                        <svg viewBox="0 0 24 24" width="12" height="12"><circle cx="12" cy="12" r="8" fill="${folderColor}"/></svg>
                    </button>
                    <button class="ho-btn-icon ho-rename-btn" title="${L.rename}">✎</button>
                    <button class="ho-btn-icon ho-delete-btn" title="${L.delete}">✕</button>
                </div>
            </div>
            <div class="ho-folder-content ${isOpen ? 'open' : ''}"></div>
        `;

        const header = div.querySelector('.ho-folder-header');
        const content = div.querySelector('.ho-folder-content');

        // Toggle folder
        header.onclick = (e) => {
            if (e.target.closest('.ho-folder-actions')) return;
            folder.isOpen = !folder.isOpen;
            saveState();
            renderFolderTree();
        };

        // Color picker
        div.querySelector('.ho-color-btn').onclick = (e) => {
            e.stopPropagation();
            showColorPicker(e.target.closest('.ho-color-btn'), folder);
        };

        // Rename folder
        div.querySelector('.ho-rename-btn').onclick = (e) => {
            e.stopPropagation();
            showRenameFolderModal(folder);
        };

        // Delete folder
        div.querySelector('.ho-delete-btn').onclick = (e) => {
            e.stopPropagation();
            showDeleteFolderConfirm(folder);
        };

        // Render notebooks in folder
        filteredNotebooks.forEach(nb => {
            content.appendChild(createNotebookItem(nb));
        });

        // Drop zone for folder
        content.dataset.folderId = folder.id;

        return div;
    }

    function createUncategorizedSection() {
        const div = document.createElement('div');
        div.className = 'ho-folder ho-uncategorized';
        div.dataset.folderId = '__uncategorized__';

        const uncategorizedNotebooks = getNotebooksInFolder(null);
        const filteredNotebooks = filterNotebooks(uncategorizedNotebooks);

        div.innerHTML = `
            <div class="ho-folder-header">
                <span class="ho-folder-arrow open">▶</span>
                <span class="ho-folder-name">${L.uncategorized}</span>
                <span class="ho-folder-count">${uncategorizedNotebooks.length}</span>
            </div>
            <div class="ho-folder-content open"></div>
        `;

        const header = div.querySelector('.ho-folder-header');
        const content = div.querySelector('.ho-folder-content');

        // Toggle
        header.onclick = () => {
            const arrow = div.querySelector('.ho-folder-arrow');
            const isOpen = content.classList.toggle('open');
            arrow.classList.toggle('open', isOpen);
        };

        // Render notebooks
        filteredNotebooks.forEach(nb => {
            content.appendChild(createNotebookItem(nb));
        });

        // Drop zone
        content.dataset.folderId = '__uncategorized__';

        return div;
    }

    function createNotebookItem(notebook) {
        const div = document.createElement('div');
        div.className = 'ho-notebook-item';
        div.dataset.notebookId = notebook.id;
        div.draggable = true;

        div.innerHTML = `
            <span class="ho-notebook-icon">📓</span>
            <span class="ho-notebook-title">${escapeHtml(notebook.title)}</span>
            <button class="ho-move-btn" title="フォルダに移動">
                <svg viewBox="0 0 24 24" width="14" height="14">
                    <path fill="currentColor" d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-6 12v-3H8v-4h6V8l5 5-5 5z"/>
                </svg>
            </button>
        `;

        // Click title to navigate
        const titleEl = div.querySelector('.ho-notebook-title');
        titleEl.onclick = (e) => {
            e.stopPropagation();
            window.location.href = notebook.url;
        };

        // Click icon to navigate
        const iconEl = div.querySelector('.ho-notebook-icon');
        iconEl.onclick = (e) => {
            e.stopPropagation();
            window.location.href = notebook.url;
        };

        // Click move button to show folder menu
        const moveBtn = div.querySelector('.ho-move-btn');
        moveBtn.onclick = (e) => {
            e.stopPropagation();
            showFolderMenu(moveBtn, notebook.id);
        };

        return div;
    }

    function showFolderMenu(anchorEl, notebookId) {
        // Remove existing menu
        const existing = document.querySelector('.ho-folder-menu');
        if (existing) existing.remove();

        const menu = document.createElement('div');
        menu.className = 'ho-folder-menu';

        // Get folders
        const folders = Object.values(state.folders)
            .sort((a, b) => (a.order || 0) - (b.order || 0));

        // Current folder
        const currentFolderId = state.mappings[notebookId] || null;

        // Build menu items
        let menuHTML = '';

        folders.forEach(folder => {
            const isActive = currentFolderId === folder.id;
            const color = getFolderColor(folder);
            menuHTML += `
                <button class="ho-folder-menu-item ${isActive ? 'active' : ''}" data-folder-id="${folder.id}">
                    <svg viewBox="0 0 24 24" width="14" height="14">
                        <path fill="${color}" d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2z"/>
                    </svg>
                    <span>${escapeHtml(folder.name)}</span>
                    ${isActive ? '<span class="ho-check">✓</span>' : ''}
                </button>
            `;
        });

        // Uncategorized option
        const isUncategorized = !currentFolderId;
        menuHTML += `
            <button class="ho-folder-menu-item ${isUncategorized ? 'active' : ''}" data-folder-id="__uncategorized__">
                <span class="ho-menu-uncategorized-icon">−</span>
                <span>${L.uncategorized}</span>
                ${isUncategorized ? '<span class="ho-check">✓</span>' : ''}
            </button>
        `;

        menu.innerHTML = menuHTML;

        // Position the menu
        const rect = anchorEl.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = `${rect.bottom + 4}px`;
        menu.style.right = `${window.innerWidth - rect.right}px`;

        document.body.appendChild(menu);

        // Handle folder selection
        menu.querySelectorAll('.ho-folder-menu-item').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const targetFolderId = btn.dataset.folderId;

                if (targetFolderId === '__uncategorized__') {
                    delete state.mappings[notebookId];
                } else {
                    state.mappings[notebookId] = targetFolderId;
                }

                saveState();
                renderFolderTree();
                menu.remove();
            };
        });

        // Close on click outside
        const closeHandler = (e) => {
            if (!menu.contains(e.target) && e.target !== anchorEl) {
                menu.remove();
                document.removeEventListener('click', closeHandler);
            }
        };
        setTimeout(() => document.addEventListener('click', closeHandler), 0);
    }

    function getNotebooksInFolder(folderId) {
        return state.notebooks.filter(nb => {
            const mappedFolder = state.mappings[nb.id];
            if (folderId === null) {
                return !mappedFolder || !state.folders[mappedFolder];
            }
            return mappedFolder === folderId;
        });
    }

    function filterNotebooks(notebooks) {
        if (!state.searchQuery) return notebooks;
        return notebooks.filter(nb =>
            nb.title.toLowerCase().includes(state.searchQuery)
        );
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // --- DRAG AND DROP ---
    function setupDragAndDrop() {
        const notebookItems = document.querySelectorAll('.ho-notebook-item');
        const dropZones = document.querySelectorAll('.ho-folder-content');

        notebookItems.forEach(item => {
            item.ondragstart = (e) => {
                e.dataTransfer.setData('text/plain', item.dataset.notebookId);
                e.dataTransfer.effectAllowed = 'move';
                item.classList.add('ho-dragging');

                setTimeout(() => {
                    item.style.opacity = '0.5';
                }, 0);
            };

            item.ondragend = () => {
                item.classList.remove('ho-dragging');
                item.style.opacity = '';
            };
        });

        dropZones.forEach(zone => {
            zone.ondragover = (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                zone.classList.add('ho-drag-over');
            };

            zone.ondragleave = (e) => {
                if (!zone.contains(e.relatedTarget)) {
                    zone.classList.remove('ho-drag-over');
                }
            };

            zone.ondrop = (e) => {
                e.preventDefault();
                zone.classList.remove('ho-drag-over');

                const notebookId = e.dataTransfer.getData('text/plain');
                if (!notebookId) return;

                const targetFolderId = zone.dataset.folderId;

                if (targetFolderId === '__uncategorized__') {
                    delete state.mappings[notebookId];
                } else {
                    state.mappings[notebookId] = targetFolderId;
                }

                saveState();
                renderFolderTree();
                log(`Moved notebook ${notebookId} to folder ${targetFolderId}`);
            };
        });

        // Also allow dropping on folder headers
        const folderHeaders = document.querySelectorAll('.ho-folder-header');
        folderHeaders.forEach(header => {
            const folder = header.closest('.ho-folder');
            if (!folder) return;

            header.ondragover = (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                header.classList.add('ho-drag-over');
            };

            header.ondragleave = () => {
                header.classList.remove('ho-drag-over');
            };

            header.ondrop = (e) => {
                e.preventDefault();
                header.classList.remove('ho-drag-over');

                const notebookId = e.dataTransfer.getData('text/plain');
                if (!notebookId) return;

                const targetFolderId = folder.dataset.folderId;

                if (targetFolderId === '__uncategorized__') {
                    delete state.mappings[notebookId];
                } else if (targetFolderId) {
                    state.mappings[notebookId] = targetFolderId;
                }

                saveState();
                renderFolderTree();
            };
        });
    }

    // --- MODALS ---
    function showCreateFolderModal() {
        showModal({
            title: L.createFolder,
            input: true,
            placeholder: L.folderName,
            onConfirm: (name) => {
                if (!name || !name.trim()) return;

                const id = generateId();
                const order = Object.keys(state.folders).length;
                state.folders[id] = {
                    id,
                    name: name.trim(),
                    order,
                    isOpen: true
                };

                saveState();
                renderFolderTree();
            }
        });
    }

    function showRenameFolderModal(folder) {
        showModal({
            title: L.rename,
            input: true,
            placeholder: L.folderName,
            defaultValue: folder.name,
            onConfirm: (name) => {
                if (!name || !name.trim()) return;
                folder.name = name.trim();
                saveState();
                renderFolderTree();
            }
        });
    }

    function showDeleteFolderConfirm(folder) {
        showModal({
            title: L.delete,
            message: L.deleteFolder,
            onConfirm: () => {
                Object.keys(state.mappings).forEach(nbId => {
                    if (state.mappings[nbId] === folder.id) {
                        delete state.mappings[nbId];
                    }
                });
                delete state.folders[folder.id];
                saveState();
                renderFolderTree();
            }
        });
    }

    function showColorPicker(anchorEl, folder) {
        // Remove existing picker
        const existing = document.querySelector('.ho-color-picker');
        if (existing) existing.remove();

        const picker = document.createElement('div');
        picker.className = 'ho-color-picker';

        const colors = FOLDER_COLORS.map(c => `
            <button class="ho-color-option ${folder.colorId === c.id ? 'selected' : ''}"
                    data-color-id="${c.id}"
                    title="${c.name}"
                    style="background-color: ${c.color}">
            </button>
        `).join('');

        picker.innerHTML = `<div class="ho-color-options">${colors}</div>`;

        // Position the picker
        const rect = anchorEl.getBoundingClientRect();
        picker.style.position = 'fixed';
        picker.style.top = `${rect.bottom + 4}px`;
        picker.style.left = `${rect.left}px`;

        document.body.appendChild(picker);

        // Handle color selection
        picker.querySelectorAll('.ho-color-option').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                folder.colorId = btn.dataset.colorId;
                saveState();
                renderFolderTree();
                picker.remove();
            };
        });

        // Close on click outside
        const closeHandler = (e) => {
            if (!picker.contains(e.target) && e.target !== anchorEl) {
                picker.remove();
                document.removeEventListener('click', closeHandler);
            }
        };
        setTimeout(() => document.addEventListener('click', closeHandler), 0);
    }

    function showModal({ title, message, input, placeholder, defaultValue, onConfirm }) {
        const existing = document.querySelector('.ho-modal-overlay');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.className = 'ho-modal-overlay';
        overlay.innerHTML = `
            <div class="ho-modal">
                <div class="ho-modal-header">${escapeHtml(title)}</div>
                ${message ? `<div class="ho-modal-message">${escapeHtml(message)}</div>` : ''}
                ${input ? `<input type="text" class="ho-modal-input" placeholder="${escapeHtml(placeholder || '')}" value="${escapeHtml(defaultValue || '')}" />` : ''}
                <div class="ho-modal-actions">
                    <button class="ho-modal-btn ho-modal-cancel">キャンセル</button>
                    <button class="ho-modal-btn ho-modal-confirm">OK</button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        const inputEl = overlay.querySelector('.ho-modal-input');
        const confirmBtn = overlay.querySelector('.ho-modal-confirm');
        const cancelBtn = overlay.querySelector('.ho-modal-cancel');

        if (inputEl) {
            inputEl.focus();
            inputEl.select();
            inputEl.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    confirmBtn.click();
                } else if (e.key === 'Escape') {
                    cancelBtn.click();
                }
            };
        }

        confirmBtn.onclick = () => {
            const value = inputEl ? inputEl.value : undefined;
            overlay.remove();
            if (onConfirm) onConfirm(value);
        };

        cancelBtn.onclick = () => {
            overlay.remove();
        };

        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        };
    }

    // --- STYLES (Cormorant Garamond + Noto Sans JP, Beige/Black formal theme) ---
    function injectStyles() {
        if (document.getElementById('ho-styles')) return;

        // Inject Google Fonts with preconnect for faster loading
        if (!document.getElementById('ho-fonts-preconnect')) {
            const preconnect = document.createElement('link');
            preconnect.id = 'ho-fonts-preconnect';
            preconnect.rel = 'preconnect';
            preconnect.href = 'https://fonts.googleapis.com';
            document.head.appendChild(preconnect);

            const preconnectStatic = document.createElement('link');
            preconnectStatic.rel = 'preconnect';
            preconnectStatic.href = 'https://fonts.gstatic.com';
            preconnectStatic.crossOrigin = 'anonymous';
            document.head.appendChild(preconnectStatic);
        }

        // Inject Google Fonts with display=swap for faster text rendering
        if (!document.getElementById('ho-fonts')) {
            const fontLink = document.createElement('link');
            fontLink.id = 'ho-fonts';
            fontLink.rel = 'stylesheet';
            fontLink.href = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600&family=Noto+Sans+JP:wght@400;500&display=swap';
            fontLink.media = 'print';  // Non-blocking load
            fontLink.onload = function() { this.media = 'all'; };  // Apply after load
            document.head.appendChild(fontLink);
        }

        const style = document.createElement('style');
        style.id = 'ho-styles';
        style.textContent = `
            /* ===== CLEAN WHITE/GRAY THEME ===== */

            /* CSS Variables */
            :root {
                --ho-bg-primary: #FFFFFF;
                --ho-bg-secondary: #F8F9FA;
                --ho-bg-tertiary: #F5F5F5;
                --ho-bg-hover: #EEEEEE;
                --ho-text-primary: #1A1A1A;
                --ho-text-secondary: #5F6368;
                --ho-text-muted: #6B7280;
                --ho-accent: #202124;
                --ho-accent-hover: #1A1A1A;
                --ho-border: #E8EAED;
                --ho-border-light: #E5E7EB;
                --ho-shadow: rgba(0, 0, 0, 0.06);
                --ho-shadow-strong: rgba(0, 0, 0, 0.12);
                --ho-font-heading: 'Cormorant Garamond', 'Noto Serif JP', Georgia, serif;
                --ho-font-body: 'Noto Sans JP', 'Hiragino Sans', sans-serif;
            }

            /* Sidebar Container - positioned to avoid layout interference */
            #ho-sidebar-container {
                position: fixed !important;
                top: 0 !important;
                left: 0 !important;
                width: 0 !important;
                height: 0 !important;
                overflow: visible !important;
                font-family: var(--ho-font-body);
                pointer-events: none !important;
                z-index: 2147483647 !important;
            }

            #ho-sidebar-tab,
            #ho-sidebar.ho-open {
                pointer-events: auto;
            }

            #ho-sidebar.ho-closed {
                pointer-events: none !important;
            }

            /* Toggle Tab */
            #ho-sidebar-tab {
                position: fixed;
                left: 0;
                top: 30%;
                transform: translateY(-50%);
                width: 28px;
                height: 56px;
                background: var(--ho-accent);
                border-radius: 0 6px 6px 0;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                color: var(--ho-bg-primary);
                box-shadow: 2px 2px 8px var(--ho-shadow-strong);
                transition: all 0.25s ease;
                z-index: 2147483647 !important;
            }

            #ho-sidebar-tab:hover {
                width: 36px;
                background: var(--ho-accent-hover);
            }

            #ho-sidebar-tab.ho-hidden {
                transform: translateY(-50%) translateX(-100%);
            }

            /* Sidebar - GPU accelerated */
            #ho-sidebar {
                position: fixed;
                left: 0;
                top: 0;
                height: 100vh;
                background: var(--ho-bg-primary);
                box-shadow: 4px 0 24px var(--ho-shadow-strong);
                display: flex;
                flex-direction: column;
                z-index: 2147483647 !important;
                transition: transform ${ANIMATION_DURATION_MS}ms cubic-bezier(0.4, 0, 0.2, 1);
                will-change: transform;
                transform: translateZ(0);  /* Force GPU layer */
                overflow: hidden;  /* Prevent external elements from overlapping */
                isolation: isolate;  /* Create new stacking context */
            }

            #ho-sidebar.ho-closed {
                transform: translateX(-100%) translateZ(0);
                visibility: hidden;
                pointer-events: none;
            }

            #ho-sidebar.ho-open {
                transform: translateX(0) translateZ(0);
                visibility: visible;
                pointer-events: auto;
            }

            /* Header */
            #ho-sidebar-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 20px 24px;
                border-bottom: 1px solid var(--ho-border);
                background: var(--ho-accent);
                color: var(--ho-bg-primary);
            }

            #ho-sidebar-header h3 {
                margin: 0;
                font-family: var(--ho-font-heading);
                font-size: 18px;
                font-weight: 500;
                letter-spacing: 0.5px;
            }

            #ho-header-actions {
                display: flex;
                gap: 8px;
            }

            #ho-header-actions button {
                width: 28px;
                height: 28px;
                border: 1px solid rgba(255,255,255,0.2);
                background: transparent;
                border-radius: 4px;
                cursor: pointer;
                color: var(--ho-bg-primary);
                display: flex;
                align-items: center;
                justify-content: center;
                transition: all 0.2s;
            }

            #ho-header-actions button:hover {
                background: rgba(255,255,255,0.1);
                border-color: rgba(255,255,255,0.3);
            }

            /* Search */
            #ho-search-area {
                padding: 12px 16px;
                border-bottom: 1px solid var(--ho-border-light);
                background: var(--ho-bg-secondary);
            }

            #ho-search-input {
                width: 100%;
                padding: 10px 14px;
                border: 1px solid var(--ho-border);
                border-radius: 4px;
                font-family: var(--ho-font-body);
                font-size: 11px;
                background: var(--ho-bg-primary);
                color: var(--ho-text-primary);
                outline: none;
                transition: border-color 0.2s, box-shadow 0.2s;
                box-sizing: border-box;
            }

            #ho-search-input::placeholder {
                color: var(--ho-text-muted);
            }

            #ho-search-input:focus {
                border-color: var(--ho-accent);
                box-shadow: 0 0 0 2px rgba(44, 44, 44, 0.1);
            }

            /* Toolbar */
            #ho-toolbar {
                padding: 12px 16px;
                border-bottom: 1px solid var(--ho-border-light);
                background: var(--ho-bg-secondary);
            }

            #ho-add-folder-btn {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 10px 14px;
                border: 1px solid var(--ho-accent);
                background: transparent;
                border-radius: 4px;
                cursor: pointer;
                color: var(--ho-accent);
                font-family: var(--ho-font-body);
                font-size: 12px;
                font-weight: 500;
                transition: all 0.2s;
                width: 100%;
                justify-content: center;
            }

            #ho-add-folder-btn:hover {
                background: var(--ho-accent);
                color: var(--ho-bg-primary);
            }

            /* Folder Tree */
            #ho-folder-tree {
                flex: 1;
                overflow-y: auto;
                padding: 16px 0;
                background: var(--ho-bg-primary);
            }

            /* Folder */
            .ho-folder {
                margin: 0 12px 8px 12px;
            }

            .ho-folder-header {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 10px 12px;
                border-radius: 4px;
                cursor: pointer;
                user-select: none;
                transition: background 0.15s;
                border: 1px solid transparent;
            }

            .ho-folder-header:hover {
                background: var(--ho-bg-hover);
            }

            .ho-folder-header.ho-drag-over {
                background: var(--ho-bg-tertiary);
                border-color: var(--ho-accent);
            }

            .ho-folder-arrow {
                font-size: 9px;
                color: var(--ho-text-muted);
                transition: transform 0.2s;
                width: 12px;
            }

            .ho-folder-arrow.open {
                transform: rotate(90deg);
            }

            .ho-folder-icon {
                font-size: 15px;
            }

            .ho-folder-name {
                flex: 1;
                font-family: var(--ho-font-heading);
                font-size: 13px;
                font-weight: 500;
                color: var(--ho-text-primary);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                letter-spacing: 0.3px;
            }

            .ho-folder-count {
                font-family: var(--ho-font-body);
                font-size: 9px;
                color: var(--ho-text-muted);
                background: var(--ho-bg-tertiary);
                padding: 2px 6px;
                border-radius: 10px;
            }

            .ho-folder-actions {
                display: none;
                gap: 4px;
            }

            .ho-folder-header:hover .ho-folder-actions {
                display: flex;
            }

            .ho-btn-icon {
                width: 24px;
                height: 24px;
                border: none;
                background: transparent;
                cursor: pointer;
                border-radius: 3px;
                font-size: 12px;
                color: var(--ho-text-muted);
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .ho-btn-icon:hover {
                background: var(--ho-bg-tertiary);
                color: var(--ho-text-primary);
            }

            /* Folder Content */
            .ho-folder-content {
                margin-left: 12px;
                padding: 4px 0;
                display: none;
                min-height: 20px;
                border-radius: 4px;
                transition: background 0.15s;
            }

            .ho-folder-content.open {
                display: block;
            }

            .ho-folder-content.ho-drag-over {
                background: var(--ho-bg-tertiary);
                outline: 1px dashed var(--ho-accent);
                outline-offset: -1px;
            }

            /* Uncategorized */
            .ho-uncategorized {
                margin-top: 12px;
                padding-top: 12px;
                border-top: 1px solid var(--ho-border-light);
            }

            .ho-uncategorized .ho-folder-name {
                color: var(--ho-text-secondary);
                font-weight: 400;
            }

            /* Notebook Item - Optimized animations */
            .ho-notebook-item {
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 7px 10px;
                margin: 2px 4px 2px 0;
                border-radius: 4px;
                cursor: pointer;
                transition: background 0.1s, border-color 0.1s, transform 0.1s;
                background: var(--ho-bg-secondary);
                border: 1px solid var(--ho-border-light);
                will-change: transform;
            }

            .ho-notebook-item:hover {
                background: var(--ho-bg-hover);
                border-color: var(--ho-border);
                transform: translateX(2px) translateZ(0);
            }

            .ho-notebook-item:active {
                transform: translateX(1px) translateZ(0);
                transition: none;
            }

            .ho-notebook-item.ho-dragging {
                opacity: 0.5;
                background: var(--ho-bg-tertiary);
            }

            .ho-notebook-icon {
                font-size: 12px;
            }

            .ho-notebook-title {
                flex: 1;
                font-family: var(--ho-font-body);
                font-size: 12px;
                color: var(--ho-text-primary);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                cursor: pointer;
            }

            /* Move Button */
            .ho-move-btn {
                width: 22px;
                height: 22px;
                border: none;
                background: transparent;
                cursor: pointer;
                border-radius: 3px;
                color: var(--ho-text-muted);
                display: flex;
                align-items: center;
                justify-content: center;
                opacity: 0;
                transition: opacity 0.15s, background 0.15s;
                flex-shrink: 0;
            }

            .ho-notebook-item:hover .ho-move-btn {
                opacity: 1;
            }

            .ho-move-btn:hover {
                background: var(--ho-bg-tertiary);
                color: var(--ho-text-primary);
            }

            /* Folder Menu */
            .ho-folder-menu {
                background: var(--ho-bg-primary);
                border: 1px solid var(--ho-border);
                border-radius: 6px;
                padding: 4px;
                box-shadow: 0 4px 16px var(--ho-shadow-strong);
                z-index: 2147483647;
                min-width: 140px;
                max-width: 200px;
            }

            .ho-folder-menu-item {
                display: flex;
                align-items: center;
                gap: 8px;
                width: 100%;
                padding: 8px 10px;
                border: none;
                background: transparent;
                cursor: pointer;
                border-radius: 4px;
                font-family: var(--ho-font-body);
                font-size: 11px;
                color: var(--ho-text-primary);
                text-align: left;
                transition: background 0.1s;
            }

            .ho-folder-menu-item:hover {
                background: var(--ho-bg-hover);
            }

            .ho-folder-menu-item.active {
                background: var(--ho-bg-secondary);
            }

            .ho-folder-menu-item span {
                flex: 1;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .ho-check {
                color: var(--ho-text-secondary);
                font-size: 12px;
                flex-shrink: 0;
            }

            .ho-menu-uncategorized-icon {
                width: 14px;
                text-align: center;
                color: var(--ho-text-muted);
                flex-shrink: 0;
            }

            /* Resize Handle */
            #ho-resize-handle {
                position: absolute;
                right: 0;
                top: 0;
                width: 5px;
                height: 100%;
                cursor: ew-resize;
                background: transparent;
                transition: background 0.2s;
            }

            #ho-resize-handle:hover {
                background: var(--ho-accent);
                opacity: 0.3;
            }

            /* Modal */
            .ho-modal-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.4);
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 2147483647;
                backdrop-filter: blur(2px);
            }

            .ho-modal {
                background: var(--ho-bg-primary);
                border-radius: 6px;
                padding: 28px;
                min-width: 340px;
                max-width: 420px;
                box-shadow: 0 12px 40px var(--ho-shadow-strong);
                border: 1px solid var(--ho-border);
            }

            .ho-modal-header {
                font-family: var(--ho-font-heading);
                font-size: 20px;
                font-weight: 500;
                margin-bottom: 20px;
                color: var(--ho-text-primary);
                letter-spacing: 0.3px;
            }

            .ho-modal-message {
                font-family: var(--ho-font-body);
                font-size: 11px;
                color: var(--ho-text-secondary);
                margin-bottom: 20px;
                line-height: 1.6;
            }

            .ho-modal-input {
                width: 100%;
                padding: 10px 12px;
                border: 1px solid var(--ho-border);
                border-radius: 4px;
                font-family: var(--ho-font-body);
                font-size: 11px;
                background: var(--ho-bg-secondary);
                color: var(--ho-text-primary);
                outline: none;
                margin-bottom: 20px;
                box-sizing: border-box;
            }

            .ho-modal-input:focus {
                border-color: var(--ho-accent);
                box-shadow: 0 0 0 2px rgba(44, 44, 44, 0.1);
            }

            .ho-modal-actions {
                display: flex;
                justify-content: flex-end;
                gap: 12px;
            }

            .ho-modal-btn {
                padding: 8px 16px;
                border-radius: 4px;
                font-family: var(--ho-font-body);
                font-size: 10px;
                font-weight: 500;
                cursor: pointer;
                transition: all 0.2s;
            }

            .ho-modal-cancel {
                border: 1px solid var(--ho-border);
                background: var(--ho-bg-primary);
                color: var(--ho-text-secondary);
            }

            .ho-modal-cancel:hover {
                background: var(--ho-bg-secondary);
                border-color: var(--ho-text-muted);
            }

            .ho-modal-confirm {
                border: none;
                background: var(--ho-accent);
                color: var(--ho-bg-primary);
            }

            .ho-modal-confirm:hover {
                background: var(--ho-accent-hover);
            }

            /* Scrollbar */
            #ho-folder-tree::-webkit-scrollbar {
                width: 6px;
            }

            #ho-folder-tree::-webkit-scrollbar-track {
                background: transparent;
            }

            #ho-folder-tree::-webkit-scrollbar-thumb {
                background: var(--ho-border);
                border-radius: 3px;
            }

            #ho-folder-tree::-webkit-scrollbar-thumb:hover {
                background: var(--ho-text-muted);
            }

            /* Loading State */
            .ho-loading {
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 40px 20px;
                color: var(--ho-text-muted);
                font-family: var(--ho-font-body);
                font-size: 10px;
            }

            .ho-loading::before {
                content: '';
                width: 16px;
                height: 16px;
                border: 2px solid var(--ho-border);
                border-top-color: var(--ho-accent);
                border-radius: 50%;
                margin-right: 10px;
                animation: ho-spin 0.8s linear infinite;
            }

            @keyframes ho-spin {
                to { transform: rotate(360deg); }
            }

            /* Color Picker */
            .ho-color-picker {
                background: var(--ho-bg-primary);
                border: 1px solid var(--ho-border);
                border-radius: 6px;
                padding: 8px;
                box-shadow: 0 4px 16px var(--ho-shadow-strong);
                z-index: 2147483647;
            }

            .ho-color-options {
                display: flex;
                gap: 6px;
                flex-wrap: wrap;
                max-width: 180px;
            }

            .ho-color-option {
                width: 24px;
                height: 24px;
                border: 2px solid transparent;
                border-radius: 50%;
                cursor: pointer;
                transition: all 0.15s;
            }

            .ho-color-option:hover {
                transform: scale(1.15);
            }

            .ho-color-option.selected {
                border-color: var(--ho-text-primary);
                box-shadow: 0 0 0 2px var(--ho-bg-primary);
            }

            /* Folder Icon SVG */
            .ho-folder-icon {
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .ho-folder-icon-svg {
                flex-shrink: 0;
            }

            /* Uncategorized without icon */
            .ho-uncategorized .ho-folder-header {
                padding-left: 20px;
            }

            /* Dark mode support */
            @media (prefers-color-scheme: dark) {
                :root {
                    --ho-bg-primary: #1A1A1A;
                    --ho-bg-secondary: #242424;
                    --ho-bg-tertiary: #2E2E2E;
                    --ho-bg-hover: #383838;
                    --ho-text-primary: #E8EAED;
                    --ho-text-secondary: #9AA0A6;
                    --ho-text-muted: #6B7280;
                    --ho-accent: #E8EAED;
                    --ho-accent-hover: #FFFFFF;
                    --ho-border: #3C4043;
                    --ho-border-light: #303134;
                    --ho-shadow: rgba(0, 0, 0, 0.3);
                    --ho-shadow-strong: rgba(0, 0, 0, 0.5);
                }

                #ho-sidebar-header {
                    background: #242424;
                }

                #ho-add-folder-btn:hover {
                    background: var(--ho-accent);
                    color: #1A1A1A;
                }

                .ho-modal-confirm {
                    color: #1A1A1A;
                }
            }

            /* Ensure Angular Material overlays (menus, dialogs) appear above sidebar */
            .cdk-overlay-container,
            .cdk-overlay-pane,
            .mat-menu-panel,
            .mat-mdc-menu-panel {
                z-index: 2147483647 !important;
            }
        `;

        document.head.appendChild(style);
    }

    // --- INITIALIZATION ---
    async function init() {
        if (!isNotebookLMPage()) {
            log('Not on NotebookLM, skipping initialization');
            return;
        }

        if (state.isInitialized) {
            log('Already initialized');
            return;
        }

        log('Initializing Home Organizer V2.2...');

        await loadState();
        injectStyles();
        createSidebar();

        state.isInitialized = true;
        log('Initialization complete');
    }

    // Cleanup on page navigation
    function cleanup() {
        const container = document.getElementById('ho-sidebar-container');
        if (container) container.remove();
        state.isInitialized = false;
        state.sidebarOpen = false;
    }

    // --- URL CHANGE DETECTION ---
    let lastUrl = location.href;
    const urlObserver = new MutationObserver(() => {
        if (location.href !== lastUrl) {
            lastUrl = location.href;
            cleanup();
            setTimeout(init, INIT_DELAY_MS);
        }
    });

    function startUrlObserver() {
        if (document.body) {
            urlObserver.observe(document.body, { childList: true, subtree: true });
            log('URL observer started');
        } else {
            setTimeout(startUrlObserver, 100);
        }
    }

    // Initial load
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            startUrlObserver();
            setTimeout(init, INIT_DELAY_MS);
        });
    } else {
        startUrlObserver();
        setTimeout(init, INIT_DELAY_MS);
    }
})();
