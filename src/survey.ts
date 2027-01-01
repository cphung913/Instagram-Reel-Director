import type { ProfileText } from "@/server/writer/types";

type Question = {
  name: keyof ProfileText;
  label: string;
  hint: string;
  /** The fewest characters that count as an answer. Zero when it can be left empty. */
  atLeast: number;
};

/** Real models write ideas anyone could post from answers like "I go to the gym". */
const SOME_DETAIL = 20;

/** The most characters an answer can have. Two or three questions with real answers need room. */
export const MAX_ANSWER = 3000;
export const MAX_TASTE = 2000;

/**
 * What a creator is asked about themselves. It has to be enough for good ideas without a single
 * past reel, so it asks for things that happened and things people say, not for descriptions.
 */
export const SURVEY: { title: string; questions: Question[] }[] = [
  {
    title: "You",
    questions: [
      {
        name: "topics",
        label: "What do you want to make reels about?",
        hint: "Narrow works better than broad. “Meal prep for night shifts” gives better ideas than “food”.",
        atLeast: 1,
      },
      {
        name: "background",
        label: "What have you done yourself that has to do with this?",
        hint: "Jobs, results, mistakes, what you're in the middle of. Numbers and years help. Just starting counts too. The app won't make up experience for you, so ideas can only use what you write here.",
        atLeast: SOME_DETAIL,
      },
      {
        name: "opinions",
        label: "What do most people get wrong about it, and why do you think so?",
        hint: "Optional. One opinion and its reason can carry a whole reel.",
        atLeast: 0,
      },
    ],
  },
  {
    title: "Your viewers",
    questions: [
      {
        name: "audience",
        label: "Who are your reels for?",
        hint: "Picture one person. What is going on in their life when your reel finds them?",
        atLeast: 1,
      },
      {
        name: "audienceQuestions",
        label: "What do they ask or get stuck on, and what do you tell them?",
        hint: "Two or three questions, each with your real answer. Without the answers, ideas come back with gaps for you to fill in.",
        atLeast: SOME_DETAIL,
      },
      {
        name: "goal",
        label: "What should they do after watching?",
        hint: "Optional. Follow you, book a call, try something tonight.",
        atLeast: 0,
      },
    ],
  },
  {
    title: "Your reels",
    questions: [
      {
        name: "style",
        label: "How do you talk when you explain something to a friend?",
        hint: "Blunt, calm, sarcastic, fast. This sets how your hooks and scripts sound.",
        atLeast: 1,
      },
      {
        name: "filming",
        label: "Where can you film, and what can you show?",
        hint: "Optional. Rooms, places, tools, things you make. Also where you can't film.",
        atLeast: 0,
      },
      {
        name: "avoid",
        label: "What should ideas stay away from?",
        hint: "Optional. Subjects, people or promises you don't want in a reel.",
        atLeast: 0,
      },
    ],
  },
];

export const QUESTIONS = SURVEY.flatMap(({ questions }) => questions);
