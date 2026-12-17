import type { CharacterId } from '../engine/state';

export interface Character {
  name: string;
  role: string;
  initials: string;
  bg: string;
  fg: string;
}

export const CHARACTERS: Record<CharacterId, Character> = {
  dev: { name: 'Dev', role: 'Your mentor', initials: 'DR', bg: '#1A1D21', fg: '#FDBA74' },
  marta: {
    name: 'Marta Voss',
    role: 'Angel investor',
    initials: 'MV',
    bg: '#6D28D9',
    fg: '#FFFFFF',
  },
  bank: { name: 'Priya Shah', role: 'Harbour Bank', initials: 'PS', bg: '#1D4ED8', fg: '#FFFFFF' },
  retail: {
    name: 'Jon Berg',
    role: 'Greenhaus Home',
    initials: 'JB',
    bg: '#15803D',
    fg: '#FFFFFF',
  },
  factory: { name: 'Mei Lin', role: 'Your factory', initials: 'ML', bg: '#A16207', fg: '#FFFFFF' },
  press: { name: 'The press', role: 'News', initials: 'PR', bg: '#BE185D', fg: '#FFFFFF' },
  grant: {
    name: 'Ines Duarte',
    role: 'Innovation Fund',
    initials: 'ID',
    bg: '#0E7490',
    fg: '#FFFFFF',
  },
  marketplace: {
    name: 'Bazaarly',
    role: 'Online marketplace',
    initials: 'BZ',
    bg: '#EA580C',
    fg: '#FFFFFF',
  },
  helper: {
    name: 'Ravi Mehta',
    role: 'Wants to join you',
    initials: 'RM',
    bg: '#0F766E',
    fg: '#FFFFFF',
  },
  rival: { name: 'A rival', role: 'Competition', initials: 'RV', bg: '#B91C1C', fg: '#FFFFFF' },
  boss: {
    name: 'Sue Park',
    role: 'Your day-job manager',
    initials: 'SP',
    bg: '#6B7280',
    fg: '#FFFFFF',
  },
  family: {
    name: 'Friends and family',
    role: 'People who believe in you',
    initials: 'FF',
    bg: '#DB2777',
    fg: '#FFFFFF',
  },
  backers: {
    name: 'The crowd',
    role: 'Crowdfunding backers',
    initials: 'CF',
    bg: '#7C3AED',
    fg: '#FFFFFF',
  },
  tax: {
    name: 'Mr Okafor',
    role: 'The tax office',
    initials: 'TO',
    bg: '#374151',
    fg: '#FDE68A',
  },
};
