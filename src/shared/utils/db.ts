export const DB_NAME = 'EclipseTabDB';
export const STORE_NAME = 'wallpapers';
export const STICKER_IMAGES_STORE = 'sticker_images';
export const FAVICONS_STORE = 'favicons'; // 新增 favicon 存储
const DB_VERSION = 3; // 升级版本到 3

export interface WallpaperItem {
    id: string;
    data: Blob;
    thumbnail?: Blob;
    createdAt: number;
    type?: 'image' | 'video'; // undefined = 'image'，向后兼容
}

export interface StickerImageItem {
    id: string;
    data: Blob;
    /** 可选：未压缩的原始图像（画布显示仍使用压缩后的 data，右键复制原图时优先使用 originalData） */
    originalData?: Blob;
}

export interface FaviconItem {
    domain: string; // 将作为主键使用
    data: Blob; // 图标图片 Blob（直接存储，不转 base64）
    isFallback: boolean;
    iconSmall?: boolean; // 标记图标为小尺寸
    lastUpdated?: number; // 记录更新时间
}

interface DBWrapper {
    // 壁纸操作
    save: (item: WallpaperItem) => Promise<string>;
    saveMultiple: (items: WallpaperItem[]) => Promise<string[]>;
    get: (id: string) => Promise<WallpaperItem | null>;
    remove: (id: string) => Promise<void>;
    removeMultiple: (ids: string[]) => Promise<void>;
    getAll: () => Promise<WallpaperItem[]>;
    // 贴纸图片操作
    saveStickerImage: (item: StickerImageItem) => Promise<string>;
    saveStickerImages: (items: StickerImageItem[]) => Promise<string[]>;
    getStickerImage: (id: string) => Promise<StickerImageItem | null>;
    getStickerImages: (ids: string[]) => Promise<Map<string, StickerImageItem>>;
    removeStickerImage: (id: string) => Promise<void>;
    removeStickerImages: (ids: string[]) => Promise<void>;
    clearAllStickerImages: () => Promise<void>;
    // Favicon 操作
    saveFavicon: (item: FaviconItem) => Promise<string>;
    saveFavicons: (items: FaviconItem[]) => Promise<string[]>;
    getFavicon: (domain: string) => Promise<FaviconItem | null>;
    getFavicons: (domains: string[]) => Promise<Map<string, FaviconItem>>;
    deleteFavicon: (domain: string) => Promise<void>;
    clearAllFavicons: () => Promise<void>;
}

class IndexedDBWrapper implements DBWrapper {
    private dbPromise: Promise<IDBDatabase> | null = null;

    private getDB(): Promise<IDBDatabase> {
        if (!this.dbPromise) {
            this.dbPromise = new Promise((resolve, reject) => {
                if (typeof window === 'undefined' || !window.indexedDB) {
                    reject(new Error('IndexedDB is not supported'));
                    return;
                }

                try {
                    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

                    request.onerror = (event) => {
                        this.dbPromise = null;
                        // Handle privacy mode restrictions (SecurityError)
                        const error = (event.target as IDBOpenDBRequest).error;
                        console.error('IndexedDB open error:', error);
                        reject(error || new Error('Failed to open IndexedDB'));
                    };

                    request.onblocked = () => {
                        console.warn('IndexedDB open blocked by another tab/connection');
                    };

                    request.onsuccess = () => {
                        const db = request.result;
                        // 浏览器意外关闭或跨标签页升级时重置缓存，避免后续事务永久 InvalidStateError
                        db.onclose = () => {
                            this.dbPromise = null;
                        };
                        db.onversionchange = () => {
                            db.close();
                            this.dbPromise = null;
                        };
                        resolve(db);
                    };

                    request.onupgradeneeded = (event) => {
                        const db = (event.target as IDBOpenDBRequest).result;
                        // v1: 创建 wallpapers store
                        if (!db.objectStoreNames.contains(STORE_NAME)) {
                            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                        }
                        // v2: 创建 sticker_images store
                        if (!db.objectStoreNames.contains(STICKER_IMAGES_STORE)) {
                            db.createObjectStore(STICKER_IMAGES_STORE, { keyPath: 'id' });
                        }
                        // v3: 创建 favicons store
                        if (!db.objectStoreNames.contains(FAVICONS_STORE)) {
                            db.createObjectStore(FAVICONS_STORE, { keyPath: 'domain' });
                        }
                    };
                } catch (e) {
                    this.dbPromise = null;
                    reject(e);
                }
            });
        }
        return this.dbPromise;
    }

    // ========================================================================
    // 壁纸操作
    // ========================================================================

    async save(item: WallpaperItem): Promise<string> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.put(item);

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve(item.id);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB Save Error:', error);
            throw error;
        }
    }

    // ========================================================================
    // 性能优化: 批量操作使用单个事务，减少事务开销
    // ========================================================================

    async saveMultiple(items: WallpaperItem[]): Promise<string[]> {
        if (items.length === 0) return [];

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const ids: string[] = [];

                items.forEach(item => {
                    store.put(item);
                    ids.push(item.id);
                });

                transaction.oncomplete = () => resolve(ids);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB SaveMultiple Error:', error);
            throw error;
        }
    }

    async get(id: string): Promise<WallpaperItem | null> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.get(id);

                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('DB Get Error:', error);
            return null;
        }
    }

    async remove(id: string): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.delete(id);

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB Remove Error:', error);
            throw error;
        }
    }

    async removeMultiple(ids: string[]): Promise<void> {
        if (ids.length === 0) return;

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);

                ids.forEach(id => {
                    store.delete(id);
                });

                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB RemoveMultiple Error:', error);
            throw error;
        }
    }

    async getAll(): Promise<WallpaperItem[]> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.getAll();

                request.onsuccess = () => resolve(request.result || []);
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('DB GetAll Error:', error);
            return [];
        }
    }

    // ========================================================================
    // 贴纸图片操作
    // ========================================================================

    async saveStickerImage(item: StickerImageItem): Promise<string> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readwrite');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);
                const request = store.put(item);

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve(item.id);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB SaveStickerImage Error:', error);
            throw error;
        }
    }

    async saveStickerImages(items: StickerImageItem[]): Promise<string[]> {
        if (items.length === 0) return [];

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readwrite');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);
                const ids: string[] = [];

                items.forEach(item => {
                    store.put(item);
                    ids.push(item.id);
                });

                transaction.oncomplete = () => resolve(ids);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB SaveStickerImages Error:', error);
            throw error;
        }
    }

    async getStickerImage(id: string): Promise<StickerImageItem | null> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readonly');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);
                const request = store.get(id);

                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('DB GetStickerImage Error:', error);
            return null;
        }
    }

    async getStickerImages(ids: string[]): Promise<Map<string, StickerImageItem>> {
        const result = new Map<string, StickerImageItem>();
        if (ids.length === 0) return result;

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readonly');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);

                ids.forEach(id => {
                    const req = store.get(id);
                    req.onsuccess = () => {
                        if (req.result) result.set(id, req.result);
                    };
                });

                transaction.oncomplete = () => resolve(result);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB GetStickerImages Error:', error);
            return result;
        }
    }

    async removeStickerImage(id: string): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readwrite');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);
                const request = store.delete(id);

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB RemoveStickerImage Error:', error);
            throw error;
        }
    }

    async removeStickerImages(ids: string[]): Promise<void> {
        if (ids.length === 0) return;

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readwrite');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);

                ids.forEach(id => {
                    store.delete(id);
                });

                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB RemoveStickerImages Error:', error);
            throw error;
        }
    }

    async clearAllStickerImages(): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STICKER_IMAGES_STORE, 'readwrite');
                const store = transaction.objectStore(STICKER_IMAGES_STORE);
                const request = store.clear();

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB ClearAllStickerImages Error:', error);
        }
    }

    // ========================================================================
    // Favicon 操作
    // ========================================================================

    async saveFavicon(item: FaviconItem): Promise<string> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(FAVICONS_STORE, 'readwrite');
                const store = transaction.objectStore(FAVICONS_STORE);
                const request = store.put(item);

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve(item.domain);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB SaveFavicon Error:', error);
            throw error;
        }
    }

    async saveFavicons(items: FaviconItem[]): Promise<string[]> {
        if (items.length === 0) return [];

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(FAVICONS_STORE, 'readwrite');
                const store = transaction.objectStore(FAVICONS_STORE);
                const domains: string[] = [];

                items.forEach(item => {
                    store.put(item);
                    domains.push(item.domain);
                });

                transaction.oncomplete = () => resolve(domains);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB SaveFavicons Error:', error);
            throw error;
        }
    }

    async getFavicon(domain: string): Promise<FaviconItem | null> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(FAVICONS_STORE, 'readonly');
                const store = transaction.objectStore(FAVICONS_STORE);
                const request = store.get(domain);

                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => reject(request.error);
            });
        } catch (error) {
            console.error('DB GetFavicon Error:', error);
            return null;
        }
    }

    async getFavicons(domains: string[]): Promise<Map<string, FaviconItem>> {
        const result = new Map<string, FaviconItem>();
        if (domains.length === 0) return result;

        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(FAVICONS_STORE, 'readonly');
                const store = transaction.objectStore(FAVICONS_STORE);

                domains.forEach(domain => {
                    const req = store.get(domain);
                    req.onsuccess = () => {
                        if (req.result) result.set(domain, req.result);
                    };
                });

                transaction.oncomplete = () => resolve(result);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB GetFavicons Error:', error);
            return result;
        }
    }

    async deleteFavicon(domain: string): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(FAVICONS_STORE, 'readwrite');
                const store = transaction.objectStore(FAVICONS_STORE);
                const request = store.delete(domain);

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB DeleteFavicon Error:', error);
        }
    }

    async clearAllFavicons(): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(FAVICONS_STORE, 'readwrite');
                const store = transaction.objectStore(FAVICONS_STORE);
                const request = store.clear();

                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
            });
        } catch (error) {
            console.error('DB ClearAllFavicons Error:', error);
        }
    }
}

export const db = new IndexedDBWrapper();
