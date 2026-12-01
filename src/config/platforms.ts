export type PlatformId =
  | 'netflix'
  | 'max'
  | 'disney'
  | 'prime'
  | 'apple'
  | 'paramount'
  | 'hulu'
  | 'shudder';

export interface PlatformConfig {
  id: PlatformId;
  name: string;
  shortName: string;
  tagline: string;
  providerId: string;
  region: string;
  accentHex: string;
  secondaryHex: string;
  primaryRgb: string;
  secondaryRgb: string;
  veilRgb: string;
  watermark: string;
  buttonTextDark?: boolean;
}

export const STREAMING_PLATFORMS: PlatformConfig[] = [
  {
    id: 'netflix',
    name: 'Netflix',
    shortName: 'Netflix',
    tagline: 'Originais, séries virais e filmes em destaque',
    providerId: '8',
    region: 'BR',
    accentHex: '#E50914',
    secondaryHex: '#FF3B30',
    primaryRgb: '229, 9, 20',
    secondaryRgb: '185, 28, 28',
    veilRgb: '18, 7, 10',
    watermark: 'NETFLIX',
  },
  {
    id: 'max',
    name: 'Max (HBO)',
    shortName: 'Max',
    tagline: 'Séries prestigiadas HBO, cinema Warner e DC',
    providerId: '1899',
    region: 'BR',
    accentHex: '#6C3CE9',
    secondaryHex: '#002BE7',
    primaryRgb: '108, 60, 233',
    secondaryRgb: '0, 43, 231',
    veilRgb: '10, 9, 28',
    watermark: 'MAX',
  },
  {
    id: 'disney',
    name: 'Disney+',
    shortName: 'Disney+',
    tagline: 'Disney, Pixar, Marvel, Star Wars e National Geographic',
    providerId: '337',
    region: 'BR',
    accentHex: '#00E5FF',
    secondaryHex: '#1E6BFF',
    primaryRgb: '0, 229, 255',
    secondaryRgb: '30, 107, 255',
    veilRgb: '7, 18, 34',
    watermark: 'DISNEY+',
    buttonTextDark: true,
  },
  {
    id: 'prime',
    name: 'Prime Video',
    shortName: 'Prime Video',
    tagline: 'Amazon Originals, ação e grandes sucessos',
    providerId: '119',
    region: 'BR',
    accentHex: '#00A8E1',
    secondaryHex: '#38BDF8',
    primaryRgb: '0, 168, 225',
    secondaryRgb: '14, 116, 144',
    veilRgb: '7, 19, 28',
    watermark: 'PRIME',
    buttonTextDark: true,
  },
  {
    id: 'apple',
    name: 'Apple TV+',
    shortName: 'Apple TV+',
    tagline: 'Produções cinematográficas originais de alta curadoria',
    providerId: '350',
    region: 'BR',
    accentHex: '#E5E5EA',
    secondaryHex: '#A1A1AA',
    primaryRgb: '229, 229, 234',
    secondaryRgb: '161, 161, 170',
    veilRgb: '14, 14, 18',
    watermark: 'APPLE TV+',
    buttonTextDark: true,
  },
  {
    id: 'paramount',
    name: 'Paramount+',
    shortName: 'Paramount+',
    tagline: 'Montanha de entretenimento, blockbusters e séries',
    providerId: '531',
    region: 'BR',
    accentHex: '#0064FF',
    secondaryHex: '#3B82F6',
    primaryRgb: '0, 100, 255',
    secondaryRgb: '37, 99, 235',
    veilRgb: '7, 14, 32',
    watermark: 'PARAMOUNT+',
  },
  {
    id: 'hulu',
    name: 'Hulu',
    shortName: 'Hulu',
    tagline: 'Séries premiadas, comédias e dramas originais (US)',
    providerId: '15',
    region: 'US',
    accentHex: '#1CE783',
    secondaryHex: '#10B981',
    primaryRgb: '28, 231, 131',
    secondaryRgb: '16, 185, 129',
    veilRgb: '7, 22, 16',
    watermark: 'HULU',
    buttonTextDark: true,
  },
  {
    id: 'shudder',
    name: 'Shudder',
    shortName: 'Shudder',
    tagline: 'Terror cult, suspense psicológico e thrillers (US)',
    providerId: '99',
    region: 'US',
    accentHex: '#B8001F',
    secondaryHex: '#7F1D1D',
    primaryRgb: '184, 0, 31',
    secondaryRgb: '127, 29, 29',
    veilRgb: '20, 6, 9',
    watermark: 'SHUDDER',
  },
];

export const PLATFORM_BY_ID: Record<PlatformId, PlatformConfig> = STREAMING_PLATFORMS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<PlatformId, PlatformConfig>,
);
