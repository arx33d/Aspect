import { WeatherGlyphKind } from '../core/weather';

interface WeatherGlyphProps {
  kind: WeatherGlyphKind;
  size?: number;
  color?: string;
}

export function WeatherGlyph({
  kind,
  size = 18,
  color = '#F5F7FA',
}: WeatherGlyphProps) {
  switch (kind) {
    case 'sun':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" stroke={color} strokeWidth="1.5" />
          <path
            d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.1 7.1M16.9 16.9L18.7 18.7M18.7 5.3L16.9 7.1M7.1 16.9L5.3 18.7"
            stroke={color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'moon':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'partly-cloudy':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M9.5 6.5V5M5 8.5L3.8 7.5M14 8.5L15.2 7.5"
            stroke={color}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M6.8 11.5A3.2 3.2 0 0 1 12.6 9.8"
            stroke={color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M7.5 19H17.2A3.3 3.3 0 0 0 17.6 12.5A4.6 4.6 0 0 0 8.8 11.4A3.8 3.8 0 0 0 7.5 19Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'cloud':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.8 18.5H17.5A3.6 3.6 0 0 0 18 11.4A5.1 5.1 0 0 0 8.2 10.2A4.2 4.2 0 0 0 6.8 18.5Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'fog':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4 9H20M6 13H18M4 17H16"
            stroke={color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'rain':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.8 15H17.5A3.4 3.4 0 0 0 18 8.3A4.8 4.8 0 0 0 8.5 7.2A3.9 3.9 0 0 0 6.8 15Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M9 17.8L8 20.5M13 17.8L12 20.5M17 17.8L16 20.5"
            stroke={color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'sleet':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.8 14.5H17.5A3.4 3.4 0 0 0 18 7.8A4.8 4.8 0 0 0 8.5 6.8A3.9 3.9 0 0 0 6.8 14.5Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M9 17.5L8.2 20.2M16 17.5L15.2 20.2"
            stroke={color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="12.2" cy="19" r="1.1" fill={color} />
        </svg>
      );
    case 'snow':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.8 14.5H17.5A3.4 3.4 0 0 0 18 7.8A4.8 4.8 0 0 0 8.5 6.8A3.9 3.9 0 0 0 6.8 14.5Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M9 17.2V20.8M7.4 18.1L10.6 19.9M10.6 18.1L7.4 19.9M15 17.2V20.8M13.4 18.1L16.6 19.9M16.6 18.1L13.4 19.9"
            stroke={color}
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'storm':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.8 14.5H17.5A3.4 3.4 0 0 0 18 7.8A4.8 4.8 0 0 0 8.5 6.8A3.9 3.9 0 0 0 6.8 14.5Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M13 14.5L10.5 18.2H13.5L11.5 21.5"
            stroke={color}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
