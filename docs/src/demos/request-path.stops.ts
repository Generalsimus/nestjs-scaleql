/** What happens to a request. Also written into the Markdown of the page. */
export const stops = [
  {
    name: 'Guards and validation',
    text: 'Your guards and pipes check the request. A refused request stops here.',
  },
  {
    name: 'Cache',
    text: 'If the answer is in Redis, the client gets it now and the rest is skipped.',
  },
  {
    name: 'Queue',
    text: 'The request waits in Redis for others, from every user and server.',
  },
  {
    name: 'Your method',
    text: 'Identical queries are merged. One server calls your method once, with the whole batch.',
  },
  {
    name: 'Answer',
    text: 'The results are cached if you asked for it. Each client gets its own answer.',
  },
];
