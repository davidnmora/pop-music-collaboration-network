// Stories: guided walks through the graph. Each step sets an era (jumping to it or playing up to it), may light
// particular artists and links, move the camera and open a ranking. The player lives in Story.svelte and App.svelte.
import type { Metric } from './stats';

export interface StoryStep {
  title: string;
  /** Paragraphs of narration. */
  text: string[];
  /** The era shown once the step has settled: [start, end), in years. */
  era: [number, number];
  /** Play the era's end forward from this year to `era[1]` (the start stays put) instead of jumping there. */
  playFrom?: number;
  /** How long that play takes, in seconds (default 8). */
  seconds?: number;
  /** Artist ids to light, with their collaborators in the era. */
  highlight?: string[];
  /** Links to draw brightest, as pairs of artist ids. Their artists are lit too. */
  links?: [string, string][];
  /** Camera: fit these artists and their collaborators ('highlight' = the highlighted ones); default, the whole graph. */
  focus?: string[] | 'highlight';
  /** Light the era's largest cluster (connected component) as a whole. */
  cluster?: boolean;
  /** Show the top artists by this measure in the story card. */
  rank?: Metric;
}

export interface Story {
  id: string;
  title: string;
  blurb: string;
  steps: StoryStep[];
}

// Figures below are from the charts through December 2026 (Top 20): check them against the Rankings panel after a
// data refresh. An era [1958, Y) runs through the end of Y - 1.
export const STORIES: Story[] = [
  {
    id: 'center',
    title: 'Who is at the center of pop collaboration?',
    blurb: 'From a sky of scattered duets to one connected continent, and the artists who hold it together.',
    steps: [
      {
        title: 'A sky of duets',
        text: [
          'Through the 1960s, sharing a billing on a hit is rare, and it mostly happens once. By the end of 1969 there are 103 artists here in 45 separate clusters (connected components), and no cluster holds more than four.',
          'There is nothing to be at the center of yet.',
        ],
        era: [1958, 1970],
        playFrom: 1959,
        seconds: 7,
      },
      {
        title: 'Many songs, few collaborators',
        text: [
          'Elvis Presley has 25 shared hits, more than anyone else until the 2010s. But 24 of them are with one group, the Jordanaires.',
          'So counting songs is not enough. To find a center we need to ask how many distinct artists someone connects, and whether they join parts of the network that would otherwise stay apart (betweenness centrality).',
        ],
        era: [1958, 1970],
        highlight: ['elvis-presley'],
        focus: 'highlight',
        rank: 'songs',
      },
      {
        title: 'The first hub is a duet partner',
        text: [
          'Marvin Gaye is the best-connected artist of the first two decades, with four distinct partners: Mary Wells, Kim Weston, Tammi Terrell and Diana Ross.',
          'Through Diana Ross his cluster reaches the Supremes, the Temptations and the Four Tops. At eight artists, it is the largest so far.',
        ],
        era: [1958, 1975],
        playFrom: 1970,
        seconds: 4,
        highlight: ['marvin-gaye', 'diana-ross', 'the-supremes'],
        focus: 'highlight',
        rank: 'collaborators',
      },
      {
        title: 'The 1980s: a chain of duets',
        text: [
          'The duet ballad links a few more. Kenny Rogers and James Ingram reach six distinct collaborators each, and they meet on one song in 1984.',
          'Their cluster grows to 18 artists by the end of the decade, with Quincy Jones, Linda Ronstadt and Kim Carnes in it. That is still only 6% of the artists in the collaboration network: pop collaboration remains an archipelago.',
        ],
        era: [1958, 1990],
        playFrom: 1975,
        seconds: 7,
        highlight: ['kenny-rogers', 'james-ingram'],
        links: [['kenny-rogers', 'james-ingram']],
        focus: 'highlight',
        rank: 'collaborators',
      },
      {
        title: 'The late 1990s: the guest verse',
        text: [
          'Hip-hop and R&B make the featured guest a habit. Between 1996 and 1999 Diddy shares hits with ten different artists, among them Mase, The Notorious B.I.G., Faith Evans and Lil\u2019 Kim.',
          'The largest cluster (connected component) jumps from 18 artists to 89. For the first time the network has a middle, and Diddy is in it.',
        ],
        era: [1958, 2000],
        playFrom: 1990,
        seconds: 9,
        highlight: ['diddy'],
        focus: 'highlight',
        rank: 'collaborators',
      },
      {
        title: 'One song can join two worlds',
        text: [
          'Clusters now merge as they grow. In December 2002, "All I Have" puts Jennifer Lopez and LL Cool J on one record, and his cluster (connected component) of seven joins the main one.',
          'That year the largest cluster grows from 116 artists to 157, the biggest jump in a single year so far.',
        ],
        era: [1958, 2003],
        playFrom: 2000,
        seconds: 5,
        highlight: ['ll-cool-j'],
        links: [['jennifer-lopez', 'll-cool-j']],
        focus: ['jennifer-lopez', 'll-cool-j'],
      },
      {
        title: 'Measuring the middle: the go-between',
        text: [
          'By the end of 2004 more than a third of all artists sit in one connected cluster. Now "center" can be measured: take every pair of artists, find the shortest chain of collaborations between them, and count how often someone is on it (betweenness centrality).',
          'Diddy is on 6.1% of those chains, ahead of R. Kelly at 3.7%. He also has the most distinct collaborators, 22.',
        ],
        era: [1958, 2005],
        playFrom: 2003,
        seconds: 4,
        highlight: ['diddy', 'r-kelly'],
        focus: 'highlight',
        rank: 'bridge',
      },
      {
        title: 'Lil Wayne arrives',
        text: [
          'Until late 2006 Lil Wayne sits in a small cluster of eight. "Make It Rain", with Fat Joe, connects him to the main one.',
          'Three years later he has the most distinct collaborators of anyone, 27. By the end of 2012 he is also the top go-between (betweenness centrality), and he has held both places ever since.',
        ],
        era: [1958, 2013],
        playFrom: 2005,
        seconds: 9,
        highlight: ['lil-wayne'],
        links: [['fat-joe', 'lil-wayne']],
        focus: 'highlight',
        rank: 'bridge',
      },
      {
        title: '2017: one song, one more bridge',
        text: [
          '"Despacito" brings Luis Fonsi and Daddy Yankee together with Justin Bieber, and Daddy Yankee\u2019s cluster (connected component) of six joins the rest.',
        ],
        era: [1958, 2018],
        playFrom: 2013,
        seconds: 6,
        highlight: ['daddy-yankee'],
        links: [
          ['luis-fonsi', 'justin-bieber'],
          ['daddy-yankee', 'justin-bieber'],
        ],
        focus: ['luis-fonsi', 'daddy-yankee', 'justin-bieber'],
      },
      {
        title: 'More than half in one cluster',
        text: [
          'By the end of 2017, 472 of the 919 artists in the collaboration network so far, just over half, are joined in a single cluster (connected component): from any one of them, a chain of shared hits leads to any other.',
          'The other 447 are spread across 173 small clusters: 121 of them are just a pair of artists, and the next largest holds only 18.',
        ],
        era: [1958, 2018],
        cluster: true,
      },
      {
        title: 'The 2000s alone: Lil Wayne and Ludacris',
        text: [
          'The picture so far adds every year on top of the last. Looking at one decade at a time shows who held the middle then.',
          'In the 2000s it is close: Lil Wayne has 25 distinct collaborators and is on 8.8% of the shortest chains (betweenness centrality), Ludacris 18 and 7.9%.',
        ],
        era: [2000, 2010],
        highlight: ['lil-wayne', 'ludacris'],
        focus: 'highlight',
        rank: 'bridge',
      },
      {
        title: 'The 2010s: Nicki Minaj',
        text: [
          'Nicki Minaj shares hits with 34 different artists in ten years and is on 16.2% of the shortest chains (betweenness centrality), the highest share anyone reaches in any decade.',
          'Lil Wayne is second, and Justin Bieber third, with collaborators from Ed Sheeran and Dan + Shay to Daddy Yankee and Skrillex.',
        ],
        era: [2010, 2020],
        highlight: ['nicki-minaj', 'lil-wayne', 'justin-bieber'],
        focus: 'highlight',
        rank: 'bridge',
      },
      {
        title: 'The 2020s: Drake',
        text: [
          'So far this decade the center is Drake, with 30 distinct collaborators, almost twice as many as anyone else (Travis Scott and Kendrick Lamar have 16), and 14.9% of the shortest chains (betweenness centrality).',
          'Next as go-betweens are The Weeknd and Post Malone. They have fewer collaborators, 11 and 8, but theirs are spread across parts of the network that are otherwise far apart.',
        ],
        era: [2020, 2027],
        highlight: ['drake', 'the-weeknd', 'post-malone'],
        focus: 'highlight',
        rank: 'bridge',
      },
      {
        title: 'So who is at the center?',
        text: [
          'Over the whole history, Lil Wayne: 59 distinct collaborators, the top go-between (betweenness centrality) and the closest to everyone else (harmonic closeness centrality). Nicki Minaj and Drake follow on closeness, and Drake has by far the most shared hits, 90.',
          'Today 637 of 1,113 artists, 57%, are joined in one cluster (connected component) that did not exist before the late 1990s. Open Rankings to see where anyone stands, in any era.',
        ],
        era: [1958, 2027],
        highlight: ['lil-wayne', 'nicki-minaj', 'drake'],
        rank: 'bridge',
      },
    ],
  },
];
