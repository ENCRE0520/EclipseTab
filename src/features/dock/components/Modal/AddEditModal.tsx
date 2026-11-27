import React, { useState, useEffect, useId, useRef } from 'react';
import { DockItem } from '@/shared/types';
import { fetchAndProcessIcon, generateTextIcon } from '@/features/dock/utils/iconFetcher';
import { compressIcon } from '@/features/theme/utils/imageCompression';
import { normalizeUrl } from '@/shared/utils/url';
import { isFaviconRef, getDomainFromRef, resolveIconUrl } from '@/features/dock/utils/iconCache';
import { Modal } from '@/shared/components/Modal/Modal';
import { useLanguage } from '@/shared/context/LanguageContext';
import styles from './AddEditModal.module.css';

interface AddEditModalProps {
  isOpen: boolean;
  item: DockItem | null;
  onClose: () => void;
  onSave: (item: Partial<DockItem>) => void;
  anchorRect?: DOMRect | null;
  hideHeader?: boolean;
  onBatchImport?: () => void;
}

export const AddEditModal: React.FC<AddEditModalProps> = ({
  isOpen,
  item,
  onClose,
  onSave,
  anchorRect,
  hideHeader,
  onBatchImport,
}) => {
  const { t } = useLanguage();
  const formId = useId();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState('');
  const [iconPreviewUrl, setIconPreviewUrl] = useState(''); // 用于预览的解析后 URL
  const [iconSmall, setIconSmall] = useState(false);
  const [isUsingFallback, setIsUsingFallback] = useState(false);
  const [textIconHue, setTextIconHue] = useState<number | null>(null);
  const [isFetchingIcon, setIsFetchingIcon] = useState(false);
  const [isProcessingIconUpload, setIsProcessingIconUpload] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const iconUploadRequestId = useRef(0);

  useEffect(() => {
    // 关闭弹窗或切换编辑对象时，忽略仍在执行的旧上传，避免其完成后覆盖新表单。
    iconUploadRequestId.current += 1;
    setIsProcessingIconUpload(false);

    // 只有在打开状态下才更新 state
    // 避免在关闭动画播放期间（isOpen=false 但组件尚未卸载）清空表单，导致视觉上的闪烁
    if (!isOpen) return;

    if (item) {
      setName(item.name);
      setUrl(item.url || '');
      setIcon(item.icon || '');
      setIconSmall(item.iconSmall || false);
      setIsUsingFallback(false);
      setTextIconHue(null);
    } else {
      setName('');
      setUrl('');
      setIcon('');
      setIconSmall(false);
      setIsUsingFallback(false);
      setTextIconHue(null);
    }
  }, [item, isOpen]);

  // 解析 icon 为可预览的 URL（处理 favicon: 引用）
  useEffect(() => {
    if (!icon) {
      setIconPreviewUrl('');
      return;
    }
    if (isFaviconRef(icon)) {
      let cancelled = false;
      const domain = getDomainFromRef(icon);
      resolveIconUrl(domain).then(url => {
        if (!cancelled) setIconPreviewUrl(url || '');
      });
      return () => { cancelled = true; };
    }
    // data URL 或其他直接可用的 URL
    setIconPreviewUrl(icon);
  }, [icon]);

  // Effect：如果使用回退图标，当名称更改时更新文本图标（颜色保持不变）
  useEffect(() => {
    if (isUsingFallback && textIconHue !== null) {
      const textToUse = name.trim() || url;
      if (textToUse) {
        setIcon(generateTextIcon(textToUse, textIconHue));
      }
    }
  }, [name, isUsingFallback, url, textIconHue]);

  const handleUrlChange = async (value: string) => {
    setUrl(value);

    // 自动获取图标逻辑
    // 我们以前会检查 !item?.icon 以避免覆盖现有图标，
    // 但是如果用户更改了 URL，他们可能想要新图标？
    // 原始逻辑是：if (value && !item?.icon)。
    // 让我们坚持原始行为，但做得更好：
    // 如果用户显式上传了图标（我们如何知道？图标状态），也许不要覆盖？
    // 但对于“添加新项”，item 为空，因此 !item?.icon 为真。
    // 对于“编辑”，这点很有效。

    if (value && (!item?.icon || !icon)) {
      // 这里的防抖处理可能会更好，但目前只是急切获取
      // 为了确保 URL 构造函数正常工作，严格规范化以进行获取
      const normalized = normalizeUrl(value);

      // 避免获取 'g', 'go', 'goo'... 的简单检查
      // 检查它是否至少包含一个点或看起来有效？
      if (!normalized.includes('.') && !normalized.includes('localhost')) return;

      setIsFetchingIcon(true);
      try {
        // 自动获取：严格要求（最小 100x100）
        // 使用 fetchAndProcessIcon 统一处理获取和压缩
        const { url: processedIcon, isFallback, iconSmall: isSmall } = await fetchAndProcessIcon(normalized, 100);
        setIsUsingFallback(isFallback);
        if (isFallback) {
          setTextIconHue(Math.floor(Math.random() * 360));
        }
        setIcon(processedIcon);
        setIconSmall(!!isSmall);
      } catch (error) {
        // 静默失败
      } finally {
        setIsFetchingIcon(false);
      }
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const requestId = ++iconUploadRequestId.current;
      setIsProcessingIconUpload(true);
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const dataUrl = event.target?.result as string;
          // 压缩图标以减少存储占用
          const compressed = await compressIcon(dataUrl);
          if (iconUploadRequestId.current !== requestId) return;
          setIcon(compressed);
          setIsUsingFallback(false); // 用户手动上传了图标
          setIconSmall(false);
        } finally {
          if (iconUploadRequestId.current === requestId) {
            setIsProcessingIconUpload(false);
          }
        }
      };
      reader.onerror = () => {
        if (iconUploadRequestId.current === requestId) {
          setIsProcessingIconUpload(false);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleUseTextIcon = () => {
    setIsUsingFallback(true);
    setIconSmall(false);
    // 每次点击按钮时生成新的随机色相
    const newHue = Math.floor(Math.random() * 360);
    setTextIconHue(newHue);
    const textToUse = name.trim() || url;
    if (textToUse) {
      setIcon(generateTextIcon(textToUse, newHue));
    }
  };

  const handleSave = () => {
    if (!name.trim()) return;

    onSave({
      name: name.trim(),
      url: normalizeUrl(url), // 保存时规范化
      icon: icon,
      iconSmall: iconSmall,
    });
  };

  const handleFetchIcon = async () => {
    if (!url) return;
    setIsFetchingIcon(true);
    try {
      const normalized = normalizeUrl(url);
      // 手动获取：宽松要求（接受任何尺寸），并且强制刷新缓存 (forceRefresh: true)
      // 使用 fetchAndProcessIcon 统一处理获取和压缩
      const { url: processedIcon, isFallback, iconSmall: isSmall } = await fetchAndProcessIcon(normalized, 0, true, true);
      setIsUsingFallback(isFallback);
      if (isFallback) {
        setTextIconHue(Math.floor(Math.random() * 360));
      }
      setIcon(processedIcon);
      setIconSmall(!!isSmall);
    } catch (error) {
      console.error('Failed to fetch icon:', error);
    } finally {
      setIsFetchingIcon(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={hideHeader ? undefined : (item ? t.modal.edit : t.modal.addNew)}
      anchorRect={anchorRect}
      hideHeader={hideHeader}
      className={styles.container}
    >
      <h2 className={styles.header}>{item ? t.modal.edit : t.modal.addNew}</h2>
      <div className={styles.divider} />

      {!item || item.type === 'app' ? (
        <div className={styles.formGroup}>
          <label className={styles.label} htmlFor={`${formId}-address`}>{t.modal.address}</label>
          <input
            id={`${formId}-address`}
            type="text"
            className={styles.input}
            value={url}
            onChange={(e) => handleUrlChange(e.target.value)}
            placeholder="https://"
          />
        </div>
      ) : null}

      <div className={styles.formGroup}>
        <label className={styles.label} htmlFor={`${formId}-name`}>{t.modal.name}</label>
        <input
          id={`${formId}-name`}
          type="text"
          className={styles.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name"
        />
      </div>

      <div className={styles.formGroup}>
        <span className={styles.label}>{t.modal.icon}</span>
        <div className={styles.iconSection}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.svg"
            onChange={handleFileSelect}
            style={{ display: 'none' }}
          />
          <div className={styles.iconPreview}>
            {iconPreviewUrl ? (
              <img src={iconPreviewUrl} alt="Icon" className={styles.iconImage} />
            ) : (
              <div className={styles.iconPlaceholder} />
            )}
          </div>
          <div className={styles.iconActions}>
            <button
              type="button"
              className={styles.actionButton}
              onClick={handleFetchIcon}
              disabled={isFetchingIcon || !url}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M3.64651 6.35352L5.64651 8.35352C5.74032 8.44736 5.8674 8.5 6 8.5C6.1326 8.5 6.25968 8.44736 6.35349 8.35352L8.35349 6.35352C8.44458 6.25932 8.495 6.13302 8.49387 6.00189C8.49274 5.87076 8.44017 5.74539 8.34744 5.65267C8.25472 5.55994 8.12935 5.50737 7.99822 5.50624C7.86709 5.50511 7.74079 5.55553 7.64651 5.64661L6.5 6.79311V4.00011C6.5 3.86749 6.44732 3.74032 6.35355 3.64645C6.25979 3.55267 6.13261 3.50011 6 3.50011C5.86739 3.50011 5.74021 3.55267 5.64645 3.64645C5.55268 3.74032 5.5 3.86749 5.5 4.00011V6.79311L4.35352 5.64661C4.25922 5.55553 4.13291 5.50511 4.00178 5.50624C3.87065 5.50737 3.74528 5.55994 3.65256 5.65267C3.55983 5.74539 3.50726 5.87076 3.50613 6.00189C3.505 6.13302 3.55542 6.25932 3.64651 6.35352Z" fill="currentColor" />
                <path d="M0.5 6C0.5 2.9625 2.9625 0.5 6 0.5C9.0375 0.5 11.5 2.9625 11.5 6C11.5 9.0375 9.0375 11.5 6 11.5C2.9625 11.5 0.5 9.0375 0.5 6ZM6 1.5C5.40905 1.5 4.82389 1.61632 4.27792 1.84254C3.73196 2.06875 3.23588 2.40016 2.81802 2.81802C2.40016 3.23588 2.06875 3.73196 1.84254 4.27792C1.61632 4.82389 1.5 5.40905 1.5 6C1.5 6.59095 1.61632 7.17611 1.84254 7.72208C2.06875 8.26804 2.40016 8.76412 2.81802 9.18198C3.23588 9.59984 3.73196 9.93125 4.27792 10.1575C4.82389 10.3837 5.40905 10.5 6 10.5C7.19347 10.5 8.33807 10.0259 9.18198 9.18198C10.0259 8.33807 10.5 7.19347 10.5 6C10.5 4.80653 10.0259 3.66193 9.18198 2.81802C8.33807 1.97411 7.19347 1.5 6 1.5Z" fill="currentColor" />
              </svg>
              {t.modal.getFromWebsite}
            </button>
            <button
              type="button"
              className={styles.actionButton}
              onClick={handleUseTextIcon}
              title="生成文字图标"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2.5 3.5C2.5 2.94772 2.94772 2.5 3.5 2.5H12.5C13.0523 2.5 13.5 2.94772 13.5 3.5V4.5C13.5 4.77614 13.2761 5 13 5H12.5C12.2239 5 12 4.77614 12 4.5V4H9V12H10C10.2761 12 10.5 12.2239 10.5 12.5V13C10.5 13.2761 10.2761 13.5 10 13.5H6C5.72386 13.5 5.5 13.2761 5.5 13V12.5C5.5 12.2239 5.72386 12 6 12H7V4H4V4.5C4 4.77614 3.77614 5 3.5 5H3C2.72386 5 2.5 4.77614 2.5 4.5V3.5Z" fill="currentColor" />
              </svg>
              {t.modal.useTextIcon}
            </button>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => fileInputRef.current?.click()}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M3.64651 5.6465L5.64651 3.6465C5.74032 3.55277 5.8674 3.50011 6 3.50011C6.1326 3.50011 6.25968 3.55277 6.35349 3.6465L8.35349 5.6465C8.44458 5.74071 8.495 5.867 8.49387 5.99813C8.49274 6.12926 8.44017 6.25463 8.34744 6.34736C8.25472 6.44008 8.12935 6.49265 7.99822 6.49378C7.86709 6.49491 7.74079 6.44449 7.64651 6.35341L6.5 5.20701V8C6.5 8.13261 6.44732 8.25979 6.35355 8.35355C6.25979 8.44732 6.13261 8.5 6 8.5C5.86739 8.5 5.74021 8.44732 5.64645 8.35355C5.55268 8.25979 5.5 8.13261 5.5 8V5.20701L4.35352 6.35341C4.25922 6.44449 4.13291 6.49491 4.00178 6.49378C3.87065 6.49265 3.74528 6.44008 3.65256 6.34736C3.55983 6.25463 3.50726 6.12926 3.50613 5.99813C3.505 5.867 3.55542 5.74071 3.64651 5.6465Z" fill="currentColor" />
                <path d="M0.5 6C0.5 2.9625 2.9625 0.5 6 0.5C9.0375 0.5 11.5 2.9625 11.5 6C11.5 9.0375 9.0375 11.5 6 11.5C2.9625 11.5 0.5 9.0375 0.5 6ZM6 1.5C5.40905 1.5 4.82389 1.61632 4.27792 1.84254C3.73196 2.06875 3.23588 2.40016 2.81802 2.81802C2.40016 3.23588 2.06875 3.73196 1.84254 4.27792C1.61632 4.82389 1.5 5.40905 1.5 6C1.5 6.59095 1.61632 7.17611 1.84254 7.72208C2.06875 8.26804 2.40016 8.76412 2.81802 9.18198C3.23588 9.59984 3.73196 9.93125 4.27792 10.1575C4.82389 10.3837 5.40905 10.5 6 10.5C7.19347 10.5 8.33807 10.0259 9.18198 9.18198C10.0259 8.33807 10.5 7.19347 10.5 6C10.5 4.80653 10.0259 3.66193 9.18198 2.81802C8.33807 1.97411 7.19347 1.5 6 1.5Z" fill="currentColor" />
              </svg>
              {t.modal.uploadNewIcon}
            </button>
          </div>
        </div>
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className={`${styles.footerButton} ${styles.cancelButton}`}
          onClick={onClose}
        >
          {t.modal.cancel}
        </button>
        <button
          type="button"
          className={`${styles.footerButton} ${styles.addButton}`}
          onClick={handleSave}
          disabled={!name.trim() || isFetchingIcon || isProcessingIconUpload}
        >
          {item ? (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M17.707 3.29301L20.77 6.35601L20.829 6.41501C21.117 6.70201 21.371 6.95501 21.558 7.26101C21.7228 7.52933 21.8442 7.82191 21.918 8.12801C22.001 8.47701 22 8.83501 22 9.24201V16.241C22 17.046 22 17.711 21.956 18.251C21.91 18.814 21.811 19.331 21.564 19.816C21.1805 20.5686 20.5686 21.1805 19.816 21.564C19.331 21.811 18.814 21.91 18.252 21.956C17.8184 21.9873 17.3837 22.0017 16.949 21.999L16.24 22H7.76H7.05C7.01101 22.002 6.97194 22.0017 6.933 21.999C6.53729 21.9991 6.14171 21.9851 5.747 21.957C5.185 21.911 4.668 21.812 4.183 21.565C3.43039 21.1815 2.81849 20.5696 2.435 19.817C2.188 19.332 2.089 18.815 2.043 18.253C2 17.71 2 17.046 2 16.242V7.75801C2 6.95301 2 6.28801 2.044 5.74801C2.09 5.18501 2.189 4.66801 2.436 4.18301C2.81949 3.43039 3.43139 2.8185 4.184 2.43501C4.669 2.18801 5.186 2.08901 5.748 2.04301C6.18161 2.01169 6.61627 1.99734 7.051 2.00001H14.674H14.758C15.165 2.00001 15.524 2.00001 15.872 2.08301C16.1781 2.15677 16.4707 2.27825 16.739 2.44301C17.045 2.62901 17.298 2.88301 17.585 3.17101L17.645 3.23101L17.707 3.29301ZM15.405 4.02801C15.317 4.00701 15.211 4.00001 14.675 4.00001H8V6.40001C7.9966 6.59641 8.00027 6.79287 8.011 6.98901H8.025C8.14 7.00001 8.303 7.00001 8.6 7.00001H15.4C15.5964 7.0034 15.7929 6.99973 15.989 6.98901V6.97501C16 6.86001 16 6.69701 16 6.40001V4.41601C15.812 4.23201 15.752 4.18301 15.694 4.14701C15.6046 4.09209 15.507 4.05159 15.405 4.02701V4.02801ZM18 6.41401V6.43201C18 6.68401 18 6.93001 17.983 7.13801C17.9677 7.40546 17.8993 7.66719 17.782 7.90801C17.5903 8.28432 17.2843 8.59026 16.908 8.78201C16.6672 8.89935 16.4054 8.96768 16.138 8.98301C15.93 9.00001 15.684 9.00001 15.432 9.00001H8.568C8.316 9.00001 8.07 9.00001 7.862 8.98301C7.59462 8.96799 7.33289 8.90001 7.092 8.78301C6.71554 8.591 6.40957 8.28469 6.218 7.90801C6.10063 7.6672 6.0323 7.40546 6.017 7.13801C6 6.93001 6 6.68401 6 6.43201V4.03101L5.911 4.03801C5.473 4.07301 5.248 4.13801 5.092 4.21801C4.71569 4.40975 4.40974 4.7157 4.218 5.09201C4.138 5.24901 4.073 5.47201 4.038 5.91201C4 6.36101 4 6.94301 4 7.80001V16.2C4 17.057 4 17.639 4.038 18.09C4.073 18.528 4.138 18.752 4.218 18.908C4.40974 19.2843 4.71569 19.5903 5.092 19.782C5.248 19.862 5.472 19.927 5.911 19.962L6 19.97V14.57C6 14.317 6 14.071 6.017 13.863C6.036 13.634 6.08 13.365 6.218 13.093C6.40974 12.7167 6.71569 12.4108 7.092 12.219C7.363 12.081 7.633 12.037 7.862 12.018C8.07 12 8.316 12 8.568 12H15.432C15.684 12 15.93 12 16.138 12.017C16.367 12.036 16.637 12.08 16.908 12.218C17.2843 12.4098 17.5903 12.7157 17.782 13.092C17.92 13.363 17.964 13.633 17.983 13.862C18 14.07 18 14.316 18 14.568V19.969L18.089 19.962C18.527 19.927 18.752 19.862 18.908 19.782C19.2843 19.5903 19.5903 19.2843 19.782 18.908C19.862 18.752 19.927 18.528 19.962 18.089C20 17.64 20 17.057 20 16.2V9.32601C20 8.78901 19.994 8.68301 19.972 8.59601C19.9475 8.49362 19.907 8.39574 19.852 8.30601C19.805 8.22901 19.735 8.15001 19.356 7.77001L18 6.41401ZM16 20V14.6C16 14.304 16 14.141 15.99 14.025L15.989 14.012L15.975 14.01C15.7835 14 15.5917 13.9966 15.4 14H8.6C8.40359 13.997 8.20713 14.001 8.011 14.012V14.025C8 14.14 8 14.304 8 14.6V20H16Z" fill="currentColor" />
              </svg>
              {t.modal.save}
            </>
          ) : (
            <>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M8 2.66667C8.17681 2.66667 8.34638 2.73691 8.47141 2.86193C8.59643 2.98696 8.66667 3.15653 8.66667 3.33334V7.33334H12.6667C12.8435 7.33334 13.013 7.40358 13.1381 7.5286C13.2631 7.65363 13.3333 7.8232 13.3333 8.00001C13.3333 8.17682 13.2631 8.34639 13.1381 8.47141C13.013 8.59644 12.8435 8.66667 12.6667 8.66667H8.66667V12.6667C8.66667 12.8435 8.59643 13.0131 8.47141 13.1381C8.34638 13.2631 8.17681 13.3333 8 13.3333C7.8232 13.3333 7.65362 13.2631 7.5286 13.1381C7.40357 13.0131 7.33334 12.8435 7.33334 12.6667V8.66667H3.33334C3.15653 8.66667 2.98696 8.59644 2.86193 8.47141C2.73691 8.34639 2.66667 8.17682 2.66667 8.00001C2.66667 7.8232 2.73691 7.65363 2.86193 7.5286C2.98696 7.40358 3.15653 7.33334 3.33334 7.33334H7.33334V3.33334C7.33334 3.15653 7.40357 2.98696 7.5286 2.86193C7.65362 2.73691 7.8232 2.66667 8 2.66667Z" fill="currentColor" />
              </svg>
              {t.modal.add}
            </>
          )}
        </button>
      </div>

      {!item && onBatchImport && (
        <>
          <div className={styles.footerDivider} />
          <button
            type="button"
            className={styles.batchCard}
            onClick={() => {
              onClose();
              setTimeout(() => onBatchImport(), 300);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t.modal.batchImport}（beta）</span>
          </button>
        </>
      )}
    </Modal>
  );
};
