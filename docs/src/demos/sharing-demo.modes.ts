interface SharingMode {
  label: string;
  text: string;
  answers: { name: string; y: number }[];
  /** For each visitor, the index of their answer. */
  answerOf: number[];
}

export const visitors = [
  { name: 'Ana', y: 35 },
  { name: 'Ben', y: 90 },
  { name: 'Admin', y: 145 },
  { name: 'Guest 1', y: 200 },
  { name: 'Guest 2', y: 255 },
];

export const sharingModes: SharingMode[] = [
  {
    label: 'No key',
    text: 'The default. Every user has their own answer. Guests have no user, so they all share one.',
    answers: [
      { name: 'Only Ana', y: 35 },
      { name: 'Only Ben', y: 90 },
      { name: 'Only Admin', y: 145 },
      { name: 'All guests', y: 227 },
    ],
    answerOf: [0, 1, 2, 3, 3],
  },
  {
    label: 'Key without user',
    text: 'For public data. Everyone shares, and your method gets no user.',
    answers: [{ name: 'Everyone', y: 145 }],
    answerOf: [0, 0, 0, 0, 0],
  },
  {
    label: 'Key with role',
    text: 'For groups. Users with the same role share. Guests have no role, so they are a group too.',
    answers: [
      { name: 'Readers', y: 62 },
      { name: 'Admins', y: 145 },
      { name: 'All guests', y: 227 },
    ],
    answerOf: [0, 0, 1, 2, 2],
  },
];
