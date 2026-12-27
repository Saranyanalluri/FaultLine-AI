export const colorTokens = {
  background: '#090B10',
  surface: '#11151D',
  elevated: '#171C26',
  border: '#252C38',
  borderStrong: '#343E4F',
  accent: '#8B5CF6',
  accentHover: '#7C3AED',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#8294AD',
  verified: '#34D399',
  failure: '#F87171',
  uncertainty: '#FBBF24',
  informational: '#60A5FA',
} as const;

export const typographyTokens = {
  display: '"Space Grotesk", system-ui, -apple-system, sans-serif',
  sans: '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;

export const spacingTokens = {
  sidebarExpandedPx: 256,
  sidebarCollapsedPx: 68,
  headerHeightPx: 56,
  contentMaxWidthPx: 1440,
} as const;

export const designTokens = {
  colors: colorTokens,
  typography: typographyTokens,
  spacing: spacingTokens,
} as const;
