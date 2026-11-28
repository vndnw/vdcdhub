'use client';

import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { WatermarkSettings, CropRect } from '@/types';
import { createDefaultSettings, formatTimemarkFilename, computeMediaCrop, ensureValidDate } from '@/types';
import ImageUploader from './ImageUploader';
import CanvasPreview from './CanvasPreview';
import ControlPanel from './ControlPanel';
import { parseExif, parseGps } from '@/utils/exifParser';
import { reverseGeocode } from '@/utils/geocoding';
import { renderWatermark, exportCanvasAsBlob, downloadBlob } from '@/utils/watermarkRenderer';
import { renderVideoWatermark } from '@/utils/videoWatermarkRenderer';
import { loadFonts } from '@/utils/fontLoader';
import {
  Download,
  Share2,
  RotateCcw,
  Image as ImageIcon,
  Film,
  Loader2,
} from 'lucide-react';

export default function Editor() {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [settings, setSettings] = useState<WatermarkSettings>(createDefaultSettings());
  const [isExporting, setIsExporting] = useState(false);
  const [exportAction, setExportAction] = useState<'download' | 'share' | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [mediaInfo, setMediaInfo] = useState<{ width: number; height: number; size: string } | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  // Optical zoom & pan state
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stageDisplaySize, setStageDisplaySize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Video export progress state
  const [videoExportProgress, setVideoExportProgress] = useState<{ progress: number; status: string } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Preload fonts on mount
  useEffect(() => {
    loadFonts();
  }, []);

  // ---- Image load handler ----
  const handleImageLoad = useCallback(async (file: File, img: HTMLImageElement) => {
    setImage(img);
    setVideo(null);
    setVideoFile(null);
    setVideoSrc(null);
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setFileName(file.name.replace(/\.[^.]+$/, ''));
    setMediaInfo({
      width: img.naturalWidth,
      height: img.naturalHeight,
      size: formatFileSize(file.size),
    });

    // Parse EXIF data
    const exif = await parseExif(file);
    const updates: Partial<WatermarkSettings> = {};

    if (exif.dateTime && !isNaN(exif.dateTime.getTime())) {
      updates.dateTime = exif.dateTime;
    } else {
      updates.dateTime = new Date();
    }

    // Try GPS from main EXIF, then dedicated GPS parser
    let lat = exif.latitude;
    let lng = exif.longitude;

    if (lat === null || lng === null) {
      const gps = await parseGps(file);
      if (gps) {
        lat = gps.latitude;
        lng = gps.longitude;
      }
    }

    if (lat !== null && lng !== null) {
      updates.latitude = lat;
      updates.longitude = lng;

      // Reverse geocode
      try {
        const geo = await reverseGeocode(lat, lng);
        if (geo) {
          updates.address = geo.address;
        }
      } catch {
        // Geocoding failure is not critical
      }
    }

    setSettings((prev) => ({ ...prev, ...updates }));
  }, []);

  // ---- Video load handler ----
  const handleVideoLoad = useCallback(async (file: File, vid: HTMLVideoElement) => {
    setImage(null);
    setVideo(vid);
    setVideoFile(file);
    setVideoSrc(vid.src);
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setFileName(file.name.replace(/\.[^.]+$/, ''));
    setMediaInfo({
      width: vid.videoWidth || 1280,
      height: vid.videoHeight || 720,
      size: formatFileSize(file.size),
    });

    const updates: Partial<WatermarkSettings> = {};
    try {
      const exif = await parseExif(file);
      if (exif.dateTime && !isNaN(exif.dateTime.getTime())) {
        updates.dateTime = exif.dateTime;
      } else {
        const fileDate = new Date(file.lastModified || Date.now());
        updates.dateTime = !isNaN(fileDate.getTime()) ? fileDate : new Date();
      }
      if (exif.latitude !== null && exif.longitude !== null) {
        updates.latitude = exif.latitude;
        updates.longitude = exif.longitude;
        try {
          const geo = await reverseGeocode(exif.latitude, exif.longitude);
          if (geo) updates.address = geo.address;
        } catch {
          // Non-critical
        }
      }
    } catch {
      const fileDate = new Date(file.lastModified || Date.now());
      updates.dateTime = !isNaN(fileDate.getTime()) ? fileDate : new Date();
    }

    setSettings((prev) => ({ ...prev, ...updates }));
  }, []);

  // ---- Settings update handler ----
  const handleSettingsChange = useCallback((updates: Partial<WatermarkSettings>) => {
    if (updates.dateTime) {
      updates.dateTime = ensureValidDate(updates.dateTime);
    }
    setSettings((prev) => ({ ...prev, ...updates }));
  }, []);

  // ---- Cancel video export ----
  const handleCancelExport = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsExporting(false);
    setVideoExportProgress(null);
  }, []);

  // ---- Export handler: Download (Direct) vs Share (Native Share) ----
  const handleExport = useCallback(async (action: 'download' | 'share') => {
    if (!image && !video) return;
    if (isExporting) return;

    setIsExporting(true);
    setExportAction(action);

    // 1. VIDEO EXPORT
    if (video && videoFile) {
      const abortCtrl = new AbortController();
      abortControllerRef.current = abortCtrl;
      setVideoExportProgress({ progress: 0, status: 'Đang chuẩn bị kết xuất video...' });

      const origW = video.videoWidth || 1280;
      const origH = video.videoHeight || 720;
      const stageW = stageDisplaySize.width || origW;
      const stageH = stageDisplaySize.height || origH;
      const crop = computeMediaCrop(origW, origH, zoom, pan.x, pan.y, stageW, stageH);

      try {
        const result = await renderVideoWatermark({
          videoFile,
          settings,
          crop,
          onProgress: (progress, status) => {
            setVideoExportProgress({ progress, status });
          },
          signal: abortCtrl.signal,
        });

        if (action === 'download') {
          // Direct file download directly to Downloads folder
          downloadBlob(result.blob, result.filename);
          showToast('Đang tải video về thư mục Downloads...');
        } else {
          // Share via Web Share API
          const mimeType = result.blob.type || 'video/mp4';
          const file = new File([result.blob], result.filename, { type: mimeType });

          if (
            typeof navigator !== 'undefined' &&
            navigator.canShare &&
            navigator.canShare({ files: [file] })
          ) {
            try {
              await navigator.share({
                files: [file],
                title: result.filename,
              });
            } catch (shareErr: any) {
              if (shareErr.name !== 'AbortError') {
                console.error('Share failed, fallback to download:', shareErr);
                downloadBlob(result.blob, result.filename);
                showToast('Không thể mở menu chia sẻ, đã tải video về máy.');
              }
            }
          } else {
            // Graceful fallback for unsupported desktop browsers
            downloadBlob(result.blob, result.filename);
            showToast('Trình duyệt chưa hỗ trợ chia sẻ trực tiếp, đã tải video về máy.');
          }
        }
      } catch (err: any) {
        if (abortCtrl.signal.aborted) {
          console.log('Video export aborted by user');
        } else {
          console.error('Video export error:', err);
          alert('Không thể xuất video: ' + (err.message || 'Lỗi không xác định'));
        }
      } finally {
        setIsExporting(false);
        setExportAction(null);
        setVideoExportProgress(null);
        abortControllerRef.current = null;
      }
      return;
    }

    // 2. IMAGE EXPORT
    if (image) {
      try {
        const origW = image.naturalWidth;
        const origH = image.naturalHeight;
        const stageW = stageDisplaySize.width || origW;
        const stageH = stageDisplaySize.height || origH;
        const crop = computeMediaCrop(origW, origH, zoom, pan.x, pan.y, stageW, stageH);

        const { canvas } = await renderWatermark(image, settings, crop);
        const blob = await exportCanvasAsBlob(canvas, 0.95);
        const outputFilename = formatTimemarkFilename(settings.dateTime, 'photo');

        if (action === 'download') {
          // Direct file download directly to Downloads folder
          downloadBlob(blob, outputFilename);
          showToast('Đang tải ảnh về thư mục Downloads...');
        } else {
          // Share via Web Share API
          const file = new File([blob], outputFilename, { type: 'image/jpeg' });

          if (
            typeof navigator !== 'undefined' &&
            navigator.canShare &&
            navigator.canShare({ files: [file] })
          ) {
            try {
              await navigator.share({
                files: [file],
                title: outputFilename,
              });
            } catch (shareErr: any) {
              if (shareErr.name !== 'AbortError') {
                console.error('Share failed, fallback to download:', shareErr);
                downloadBlob(blob, outputFilename);
                showToast('Không thể mở menu chia sẻ, đã tải ảnh về máy.');
              }
            }
          } else {
            // Graceful fallback for unsupported desktop browsers
            downloadBlob(blob, outputFilename);
            showToast('Trình duyệt chưa hỗ trợ chia sẻ trực tiếp, đã tải ảnh về máy.');
          }
        }
      } catch (err) {
        console.error('Export failed:', err);
        alert('Không thể lưu ảnh. Vui lòng thử lại.');
      } finally {
        setIsExporting(false);
        setExportAction(null);
      }
    }
  }, [image, video, videoFile, settings, fileName, zoom, pan, stageDisplaySize, isExporting, showToast]);

  // ---- Reset ----
  const handleReset = useCallback(() => {
    if (videoSrc) {
      URL.revokeObjectURL(videoSrc);
    }
    setImage(null);
    setVideo(null);
    setVideoFile(null);
    setVideoSrc(null);
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setFileName('');
    setSettings(createDefaultSettings());
    setMediaInfo(null);
  }, [videoSrc]);

  // ---- Upload screen ----
  if (!image && !video) {
    return <ImageUploader onImageLoad={handleImageLoad} onVideoLoad={handleVideoLoad} />;
  }

  // ---- Editor screen: Split Mobile View vs Desktop Side-by-Side ----
  return (
    <div className="h-[calc(100dvh-48px)] flex flex-col lg:flex-row overflow-hidden relative fade-in">
      {/* ============================================================ */}
      {/* 1. TOP STICKY PREVIEW (Mobile: 44dvh sticky / Desktop: flex-1) */}
      {/* ============================================================ */}
      <div className="h-[43dvh] sm:h-[46dvh] lg:h-full lg:flex-1 flex flex-col flex-none relative bg-black/80 border-b lg:border-b-0 lg:border-r border-editor-border overflow-hidden">
        {/* Desktop Header */}
        <div className="hidden lg:flex items-center justify-between px-5 py-2.5 border-b border-editor-border bg-editor-surface/60">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
              {video ? (
                <>
                  <Film size={14} className="text-accent" />
                  <span>VDCD Húp — Timemark Video</span>
                </>
              ) : (
                <>
                  <ImageIcon size={14} className="text-neutral-400" />
                  <span>VDCD Húp — Timemark Stamp</span>
                </>
              )}
            </span>
            {mediaInfo && (
              <span className="text-xs text-neutral-500">
                {mediaInfo.width} × {mediaInfo.height} • {mediaInfo.size}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleReset}
              className="px-3 py-1.5 rounded-xl text-xs text-neutral-400 hover:text-white bg-editor-surface border border-editor-border transition-colors flex items-center gap-1.5 min-h-[36px]"
            >
              <RotateCcw size={13} />
              Chọn tệp khác
            </button>
            <button
              onClick={() => handleExport('share')}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-neutral-200 hover:text-white bg-editor-surface border border-editor-border hover:border-neutral-500 transition-colors flex items-center gap-1.5 min-h-[36px]"
            >
              {isExporting && exportAction === 'share' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Share2 size={13} />
              )}
              Chia sẻ
            </button>
            <button
              onClick={() => handleExport('download')}
              disabled={isExporting}
              className="btn-download !w-auto !py-1.5 !px-4 !text-xs !rounded-xl !min-h-[36px] flex items-center gap-1.5"
            >
              {isExporting && exportAction === 'download' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Download size={14} />
              )}
              {isExporting && exportAction === 'download'
                ? video
                  ? 'Đang xuất...'
                  : 'Đang lưu...'
                : video
                ? 'Tải video về (MP4)'
                : 'Tải ảnh về'}
            </button>
          </div>
        </div>

        {/* Floating Quick Action Button on Mobile Preview */}
        <button
          onClick={handleReset}
          className="lg:hidden absolute top-2.5 right-2.5 z-40 px-2.5 py-1.5 rounded-lg bg-black/60 backdrop-blur-md border border-white/20 text-white text-xs font-medium flex items-center gap-1 shadow-lg active:scale-95 transition-transform"
        >
          <RotateCcw size={12} />
          <span>Đổi tệp</span>
        </button>

        {/* Live Canvas / Video Preview */}
        <div className="flex-1 overflow-hidden flex flex-col">
          <CanvasPreview
            image={image}
            video={video}
            videoSrc={videoSrc}
            settings={settings}
            canvasRef={canvasRef}
            overlayCanvasRef={overlayCanvasRef}
            videoRef={videoRef}
            zoom={zoom}
            pan={pan}
            onZoomChange={setZoom}
            onPanChange={setPan}
            onStageSizeChange={setStageDisplaySize}
          />
        </div>
      </div>

      {/* ============================================================ */}
      {/* 2. BOTTOM SCROLLABLE CONTROL SHEET (Remaining height)        */}
      {/* ============================================================ */}
      <div className="flex-1 lg:w-[380px] xl:w-[420px] lg:flex-none flex flex-col overflow-hidden bg-editor-bg pb-20 lg:pb-0">
        <ControlPanel settings={settings} onChange={handleSettingsChange} />
      </div>

      {/* ============================================================ */}
      {/* 3. STICKY BOTTOM ACTION BAR (Mobile Only)                    */}
      {/* ============================================================ */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-editor-bg/95 backdrop-blur-lg border-t border-editor-border px-3.5 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex items-center gap-2.5 w-full">
          {/* 1. Primary: Tải về (~68% width) */}
          <button
            type="button"
            onClick={() => handleExport('download')}
            disabled={isExporting}
            className="btn-download flex-[7] !w-auto !px-3 font-bold"
          >
            {isExporting && exportAction === 'download' ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Download size={18} />
            )}
            <span className="truncate">
              {isExporting && exportAction === 'download'
                ? video
                  ? 'Đang xuất video...'
                  : 'Đang xuất ảnh...'
                : video
                ? 'Tải video (MP4)'
                : 'Tải ảnh về'}
            </span>
          </button>

          {/* 2. Secondary: Chia sẻ (~32% width) */}
          <button
            type="button"
            onClick={() => handleExport('share')}
            disabled={isExporting}
            className="flex-[3] py-3.5 px-3 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 min-h-[48px] bg-editor-surface border border-editor-border text-white hover:bg-neutral-800 active:scale-98 transition-all shadow-lg"
          >
            {isExporting && exportAction === 'share' ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Share2 size={18} />
            )}
            <span className="truncate">Chia sẻ</span>
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 4. VIDEO EXPORT PROGRESS MODAL                               */}
      {/* ============================================================ */}
      {videoExportProgress && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-2xl bg-editor-surface border border-editor-border p-6 shadow-2xl flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-2xl bg-accent/20 text-accent flex items-center justify-center mb-4">
              <Film size={24} className="animate-pulse" />
            </div>

            <h3 className="text-base font-bold text-white mb-1">
              Đang xuất video Timemark...
            </h3>
            <p className="text-xs text-neutral-400 mb-5">
              {videoExportProgress.status || 'Vui lòng giữ ứng dụng mở trong khi xử lý'}
            </p>

            {/* Progress Bar */}
            <div className="w-full bg-neutral-800 rounded-full h-2.5 mb-2 overflow-hidden border border-white/10">
              <div
                className="bg-gradient-to-r from-accent to-accent-light h-full rounded-full transition-all duration-150"
                style={{ width: `${Math.min(100, Math.max(0, videoExportProgress.progress))}%` }}
              />
            </div>

            <div className="flex justify-between w-full text-[11px] font-mono text-neutral-400 mb-6">
              <span>Tiến độ</span>
              <span className="font-bold text-accent">{videoExportProgress.progress}%</span>
            </div>

            <button
              type="button"
              onClick={handleCancelExport}
              className="w-full py-2.5 rounded-xl border border-white/20 text-xs font-semibold text-neutral-300 hover:text-white hover:bg-white/10 active:scale-98 transition-all"
            >
              Hủy xuất video
            </button>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 5. TOAST NOTIFICATION                                        */}
      {/* ============================================================ */}
      {toastMessage && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-neutral-900/95 text-white text-xs font-medium border border-white/20 backdrop-blur-md shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
