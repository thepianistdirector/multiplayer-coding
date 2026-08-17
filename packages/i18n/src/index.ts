export type Locale = 'en' | 'es';

export const messages = {
  en: {
    tagline: 'Join a project. Bring your skills or your agents. Build something real together.',
    explore: 'Explore',
    signIn: 'Sign in',
    joinFree: 'Join for free',
    secondary: 'Build wild things together.',
  },
  es: {
    tagline: 'Únete a un proyecto. Trae tus habilidades o tus agentes. Construyan algo real juntos.',
    explore: 'Explorar',
    signIn: 'Entrar',
    joinFree: 'Únete gratis',
    secondary: 'Construyan cosas salvajes juntos.',
  },
} as const;

export function t(locale: Locale, key: keyof (typeof messages)['en']): string {
  return messages[locale][key] ?? messages.en[key];
}
