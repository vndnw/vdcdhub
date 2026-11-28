// ============================================================
// Timemark Clone — Shared Types
// ============================================================

export type TemplateType = 'classic' | 'fieldwork' | 'minimalist';

export type DateFormatType = 'vi-standard' | 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'MMM DD, YYYY';

export type LanguageType = 'vi' | 'en';

export type WatermarkPosition = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

export interface WatermarkSettings {
  // Template
  template: TemplateType;

  // Language
  language: LanguageType;

  // Date & Time
  dateTime: Date;
  showSeconds: boolean;
  dateFormat: DateFormatType;

  // Location
  address: string;
  latitude: number | null;
  longitude: number | null;
  showLocationPin: boolean;

  // Custom fields
  note: string;
  weather: string;
  altitude: string;
  photographer: string;
  title: string; // For fieldwork card header

  // Verification & badges
  hashId: string;
  showVerifiedBadge: boolean;
  showCoordinates: boolean;

  // Toggle visibility
  showNote: boolean;
  showWeather: boolean;
  showAltitude: boolean;
  showPhotographer: boolean;

  // Visual adjustments
  scale: number;       // 0.5 to 1.5
  opacity: number;     // 0 to 1
  position: WatermarkPosition;
  accentColor: string; // hex color

  // Custom logo
  customLogo: string | null; // data URL
}

export interface ExifData {
  dateTime: Date | null;
  latitude: number | null;
  longitude: number | null;
  make: string | null;
  model: string | null;
}

export interface GeocodingResult {
  address: string;
  displayName: string;
}

// Generate random Timemark hash ID (e.g., P1CM1HMA3TCPAL)
export function generateRandomHashId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  for (let i = 0; i < 14; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Default settings factory
export function createDefaultSettings(): WatermarkSettings {
  return {
    template: 'classic',
    language: 'vi',
    dateTime: new Date(),
    showSeconds: false,
    dateFormat: 'vi-standard',
    address: '16 Lê Thái Tổ, P.Vũng Áng, Hà Tĩnh',
    latitude: 18.066667,
    longitude: 106.316667,
    showLocationPin: false,
    note: '',
    weather: '',
    altitude: '',
    photographer: '',
    title: 'Site Inspection',
    hashId: 'P1CM1HMA3TCPAL',
    showNote: false,
    showWeather: false,
    showAltitude: false,
    showPhotographer: false,
    showVerifiedBadge: true,
    showCoordinates: false, // Default false to match clean Timemark app look
    scale: 1.0,
    opacity: 1.0,
    position: 'bottom-left',
    accentColor: '#FFC107',
    customLogo: null,
  };
}

// Safe Date validator
export function ensureValidDate(date: any): Date {
  if (date instanceof Date && !isNaN(date.getTime())) {
    return date;
  }
  if (typeof date === 'string' || typeof date === 'number') {
    const parsed = new Date(date);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

// Date formatting utility
export function formatDate(date: Date, format: DateFormatType, language: LanguageType = 'vi'): string {
  const d = ensureValidDate(date);
  const day = d.getDate().toString().padStart(2, '0');
  const month = (d.getMonth() + 1).toString().padStart(2, '0');
  const monthNum = (d.getMonth() + 1).toString();
  const year = d.getFullYear().toString();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  switch (format) {
    case 'vi-standard':
      // Authentic Timemark format: DD Tháng MM,YYYY (no space after comma)
      return `${day} Tháng ${monthNum},${year}`;
    case 'DD/MM/YYYY':
      return `${day}/${month}/${year}`;
    case 'YYYY-MM-DD':
      return `${year}-${month}-${day}`;
    case 'MMM DD, YYYY':
      return `${months[d.getMonth()]} ${day}, ${year}`;
    default:
      if (language === 'vi') {
        return `${day} Tháng ${monthNum},${year}`;
      }
      return `${day}/${month}/${year}`;
  }
}

export function formatTime(date: Date, showSeconds: boolean): string {
  const d = ensureValidDate(date);
  const hours = d.getHours().toString().padStart(2, '0');
  const minutes = d.getMinutes().toString().padStart(2, '0');
  if (showSeconds) {
    const seconds = d.getSeconds().toString().padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
  }
  return `${hours}:${minutes}`;
}

export function getDayOfWeek(date: Date, language: LanguageType = 'vi'): string {
  const d = ensureValidDate(date);
  const daysVi = [
    'Chủ Nhật',
    'Thứ Hai',
    'Thứ Ba',
    'Thứ Tư',
    'Thứ Năm',
    'Thứ Sáu',
    'Thứ Bảy',
  ];
  const daysEn = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];
  return language === 'vi' ? daysVi[d.getDay()] : daysEn[d.getDay()];
}

export function formatCoordinates(lat: number | null, lng: number | null): string {
  if (lat === null || lng === null) return '';
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Compute the source media crop rectangle (x, y, width, height)
 * based on zoom (1.0x - 3.0x) and display pan coordinates.
 * Clamps strictly within media bounds to ensure zero empty black bars.
 */
export function computeMediaCrop(
  origW: number,
  origH: number,
  zoom: number,
  panX: number,
  panY: number,
  stageW: number,
  stageH: number
): CropRect {
  const clampedZoom = Math.max(1.0, Math.min(3.0, zoom));
  const cropWidth = origW / clampedZoom;
  const cropHeight = origH / clampedZoom;

  if (clampedZoom <= 1.0) {
    return { x: 0, y: 0, width: origW, height: origH };
  }

  const maxPanX = (stageW * (clampedZoom - 1)) / 2;
  const maxPanY = (stageH * (clampedZoom - 1)) / 2;

  const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, panX));
  const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, panY));

  const normPanX = maxPanX > 0 ? clampedPanX / maxPanX : 0;
  const normPanY = maxPanY > 0 ? clampedPanY / maxPanY : 0;

  const centerCropX = (origW - cropWidth) / 2;
  const centerCropY = (origH - cropHeight) / 2;

  const cropX = Math.round(centerCropX - normPanX * centerCropX);
  const cropY = Math.round(centerCropY - normPanY * centerCropY);

  return {
    x: Math.max(0, Math.min(origW - cropWidth, cropX)),
    y: Math.max(0, Math.min(origH - cropHeight, cropY)),
    width: Math.round(cropWidth),
    height: Math.round(cropHeight),
  };
}

/**
 * Generate authentic Timemark filename based on the selected watermark Date & Time:
 * - Photo: IMG_YYYYMMDD_HHMMSS.jpg
 * - Video: VID_YYYYMMDD_HHMMSS.mp4
 */
export function formatTimemarkFilename(date: Date, type: 'photo' | 'video'): string {
  const d = ensureValidDate(date);
  const year = d.getFullYear().toString();
  const month = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  const hours = d.getHours().toString().padStart(2, '0');
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const seconds = d.getSeconds().toString().padStart(2, '0');

  const prefix = type === 'photo' ? 'IMG' : 'VID';
  const ext = type === 'photo' ? 'jpg' : 'mp4';

  return `${prefix}_${year}${month}${day}_${hours}${minutes}${seconds}.${ext}`;
}
