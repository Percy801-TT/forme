export type WorkScene = {
  id: string;
  en: string;
  prefill: string;
  image: string;
  description: string;
  question: string;
  starters: readonly [string, string, string];
};

export type WorkCategory = {
  id: string;
  en: string;
  prefill: string;
  description: string;
  scenes: WorkScene[];
};

type SceneSource = {
  id: string;
  en: string;
  prefill: string;
  image: string;
};

type CategorySource = {
  id: string;
  en: string;
  prefill: string;
  scenes: SceneSource[];
};

const CATEGORY_DESCRIPTION: Record<string, string> = {
  review: "A review, a promotion, or the raise you have to ask for.",
  presenting: "An interview, a presentation, or speaking in the room.",
  "difficult-people": "Left out, credit taken, or blamed for someone else's work.",
  transition: "A layoff, a notice, the end of leave, or a first day.",
  burnout: "Late nights, after-hours messages, or too many roles.",
  decisions: "Whether to stay, or which offer to take.",
  overthinking: "The same mistake, on a loop.",
  goals: "A missed target, or asking for what you need.",
};

const SCENE_COPY: Record<string, { description: string; question: string; starters: readonly [string, string, string] }> = {
  "annual-review": {
    description: "The review is already on the calendar.",
    question: "What do you want to walk in holding?",
    starters: [
      "My annual review is in two hours.",
      "I keep rehearsing the review and none of it sounds like me.",
      "I want to walk into the review without bracing.",
    ],
  },
  promotion: {
    description: "The decision lands tomorrow morning.",
    question: "What happens in you while you wait?",
    starters: [
      "I find out about the promotion tomorrow morning.",
      "I can't tell if I want the promotion or just the relief.",
      "Waiting until morning is the hard part.",
    ],
  },
  "asking-for-a-raise": {
    description: "The ask has a day on it.",
    question: "What makes asking feel so hard?",
    starters: [
      "I have to ask for a raise on Friday.",
      "I know the number and I still don't want to say it.",
      "I keep rewriting the sentence I'll use.",
    ],
  },
  interview: {
    description: "The conversation is close.",
    question: "What are you carrying into the room?",
    starters: [
      "My interview is in thirty minutes.",
      "I want them to see the work, not the nerves.",
      "My mind is already in the interview.",
    ],
  },
  presentation: {
    description: "The team hears it this afternoon.",
    question: "What are you afraid they'll see?",
    starters: [
      "I have to present to the team this afternoon.",
      "The slides are done and I still feel unprepared.",
      "I want to get through the presentation without rushing.",
    ],
  },
  speaking: {
    description: "You have to stand up in the room today.",
    question: "What happens in your body before you speak?",
    starters: [
      "I have to speak in front of the room today.",
      "My voice goes thin as soon as people look up.",
      "I want the first sentence to come out steady.",
    ],
  },
  "being-sidelined": {
    description: "The meeting happened without you again.",
    question: "What did being left out bring up?",
    starters: [
      "I was left out of the meeting again today.",
      "They decided it without me and I found out after.",
      "I keep wondering what I did to be left out.",
    ],
  },
  "credit-taken": {
    description: "Someone else took the work you did.",
    question: "What do you want to say that you haven't?",
    starters: [
      "A colleague took credit for my work today.",
      "I smiled when they took the credit and I hated it.",
      "I want to say it was my work without starting a fight.",
    ],
  },
  "being-blamed": {
    description: "The fault landed on you this morning.",
    question: "What are you holding that isn't yours?",
    starters: [
      "I got blamed for something that wasn't mine this morning.",
      "I started explaining and then I just went quiet.",
      "I know it wasn't mine and I still feel guilty.",
    ],
  },
  layoff: {
    description: "The role is being cut.",
    question: "What landed when you heard?",
    starters: [
      "This morning I found out my role is being cut.",
      "I keep reading the message to see if I missed a softer line.",
      "I don't know what Monday looks like now.",
    ],
  },
  quitting: {
    description: "The notice goes in tomorrow.",
    question: "What are you leaving with?",
    starters: [
      "I am handing in my notice tomorrow.",
      "I have the notice written and I haven't sent it.",
      "I want to leave without spending the night arguing with myself.",
    ],
  },
  "returning-from-leave": {
    description: "Monday is the first day back.",
    question: "What are you walking back into?",
    starters: [
      "I go back to work on Monday after leave.",
      "I don't know which version of the job I'm walking into.",
      "I want Monday to be ordinary.",
    ],
  },
  "starting-a-new-job": {
    description: "Monday is the first day there.",
    question: "What do you want the first day to feel like?",
    starters: [
      "I start the new job on Monday.",
      "I keep picturing the first morning and losing the thread.",
      "I want to arrive as myself, not as a performance.",
    ],
  },
  overtime: {
    description: "Every night this week has gone past ten.",
    question: "What would stopping tonight cost you?",
    starters: [
      "I've worked past ten every night this week.",
      "I close the laptop and then I open it again.",
      "I am tired in a way sleep isn't fixing.",
    ],
  },
  "after-hours-messages": {
    description: "The messages keep coming after midnight.",
    question: "What happens when the phone lights up?",
    starters: [
      "My manager messaged me again after midnight.",
      "I hear the phone and my shoulders go up.",
      "I want to leave it until morning.",
    ],
  },
  "too-many-hats": {
    description: "Three roles, and none of them are finished.",
    question: "Which role is asking too much?",
    starters: [
      "I am covering three roles and none of them are finished.",
      "Every task feels like the one that proves I'm behind.",
      "I don't know which hat to take off first.",
    ],
  },
  "saying-no": {
    description: "Tomorrow's meeting needs a no.",
    question: "What are you afraid a no will cost?",
    starters: [
      "I need to say no in tomorrow's meeting and I can't.",
      "I practice the no and then I hear myself agreeing.",
      "I want the no to be a sentence, not an apology.",
    ],
  },
  "stay-or-go": {
    description: "The choice is stay or leave.",
    question: "What would staying cost, and what would leaving cost?",
    starters: [
      "I have to decide whether to stay or leave.",
      "Both choices feel like the wrong one after midnight.",
      "I want to know which one is mine.",
    ],
  },
  "choosing-an-offer": {
    description: "Two offers, and Friday is the deadline.",
    question: "What does each offer ask of you?",
    starters: [
      "I have two offers and I have to answer by Friday.",
      "I like both and I trust neither completely.",
      "Friday is close and I still don't have the sentence.",
    ],
  },
  perfectionism: {
    description: "The same paragraph, rewritten for hours.",
    question: "What are you trying to get right?",
    starters: [
      "I rewrote the same paragraph for two hours tonight.",
      "Done doesn't feel available to me.",
      "I want to send it before I open it again.",
    ],
  },
  "imposter-syndrome": {
    description: "The fear that they will notice.",
    question: "What are you sure they'll find out?",
    starters: [
      "I keep waiting for them to notice I don't belong.",
      "Every compliment sounds like they haven't looked closely yet.",
      "I want to do the work without waiting to be found out.",
    ],
  },
  "missing-your-targets": {
    description: "The quarter closed short of the target.",
    question: "What does missing it say to you?",
    starters: [
      "I missed the target again this quarter.",
      "The number is on the slide and I can't look at it.",
      "I want the miss to be a fact, not a verdict.",
    ],
  },
  "asking-for-resources": {
    description: "You need help, and you don't know how to ask.",
    question: "What do you need, and who has it?",
    starters: [
      "I need to ask for resources and I don't know how.",
      "I can see what I need and I still don't ask.",
      "I want the ask to sound like a plan, not a failure.",
    ],
  },
};

const WORK_CATEGORY_SOURCE: CategorySource[] = [
  {
    id: "review",
    en: "Review",
    prefill: "My annual review is in two hours.",
    scenes: [
      { id: "annual-review", en: "Annual review", prefill: "My annual review is in two hours.", image: "/home/w2.jpg" },
      { id: "promotion", en: "Promotion", prefill: "I find out about the promotion tomorrow morning.", image: "/home/w5.jpg" },
      { id: "asking-for-a-raise", en: "Asking for a raise", prefill: "I have to ask for a raise on Friday.", image: "/home/m2.jpg" },
    ],
  },
  {
    id: "presenting",
    en: "Presenting",
    prefill: "I have to present in thirty minutes.",
    scenes: [
      { id: "interview", en: "Interview", prefill: "My interview is in thirty minutes.", image: "/home/w3.jpg" },
      { id: "presentation", en: "Presentation", prefill: "I have to present to the team this afternoon.", image: "/home/w6.jpg" },
      { id: "speaking", en: "Speaking", prefill: "I have to speak in front of the room today.", image: "/home/b1.jpg" },
    ],
  },
  {
    id: "difficult-people",
    en: "Difficult people",
    prefill: "A colleague took credit for my work today.",
    scenes: [
      { id: "being-sidelined", en: "Being sidelined", prefill: "I was left out of the meeting again today.", image: "/home/f5.jpg" },
      { id: "credit-taken", en: "Credit taken", prefill: "A colleague took credit for my work today.", image: "/home/m3.jpg" },
      { id: "being-blamed", en: "Being blamed", prefill: "I got blamed for something that wasn't mine this morning.", image: "/home/b4.jpg" },
    ],
  },
  {
    id: "transition",
    en: "Transition",
    prefill: "This morning I found out my role is being cut.",
    scenes: [
      { id: "layoff", en: "Layoff", prefill: "This morning I found out my role is being cut.", image: "/home/w4.jpg" },
      { id: "quitting", en: "Quitting", prefill: "I am handing in my notice tomorrow.", image: "/home/f6.jpg" },
      { id: "returning-from-leave", en: "Returning from leave", prefill: "I go back to work on Monday after leave.", image: "/home/b2.jpg" },
      { id: "starting-a-new-job", en: "Starting a new job", prefill: "I start the new job on Monday.", image: "/home/f1.jpg" },
    ],
  },
  {
    id: "burnout",
    en: "Burnout",
    prefill: "I've worked past ten every night this week.",
    scenes: [
      { id: "overtime", en: "Overtime", prefill: "I've worked past ten every night this week.", image: "/home/b3.jpg" },
      { id: "after-hours-messages", en: "After-hours messages", prefill: "My manager messaged me again after midnight.", image: "/home/b5.jpg" },
      { id: "too-many-hats", en: "Too many hats", prefill: "I am covering three roles and none of them are finished.", image: "/home/m5.jpg" },
      { id: "saying-no", en: "Saying no", prefill: "I need to say no in tomorrow's meeting and I can't.", image: "/home/f4.jpg" },
    ],
  },
  {
    id: "decisions",
    en: "Decisions",
    prefill: "I have to decide whether to stay or leave.",
    scenes: [
      { id: "stay-or-go", en: "Stay or go", prefill: "I have to decide whether to stay or leave.", image: "/home/m4.jpg" },
      { id: "choosing-an-offer", en: "Choosing an offer", prefill: "I have two offers and I have to answer by Friday.", image: "/home/m6.jpg" },
    ],
  },
  {
    id: "overthinking",
    en: "Overthinking",
    prefill: "I keep replaying one mistake from the meeting.",
    scenes: [
      { id: "perfectionism", en: "Perfectionism", prefill: "I rewrote the same paragraph for two hours tonight.", image: "/home/f2.jpg" },
      { id: "imposter-syndrome", en: "Imposter syndrome", prefill: "I keep waiting for them to notice I don't belong.", image: "/home/f3.jpg" },
    ],
  },
  {
    id: "goals",
    en: "Goals",
    prefill: "I need to ask for resources and I don't know how.",
    scenes: [
      { id: "missing-your-targets", en: "Missing your targets", prefill: "I missed the target again this quarter.", image: "/home/m1.jpg" },
      { id: "asking-for-resources", en: "Asking for resources", prefill: "I need to ask for resources and I don't know how.", image: "/home/b6.jpg" },
    ],
  },
];

export function findWorkCategory(categoryId: string): WorkCategory | undefined {
  return WORK_CATEGORIES.find((category) => category.id === categoryId);
}

export function findWorkScene(categoryId: string, sceneId: string): WorkScene | undefined {
  return findWorkCategory(categoryId)?.scenes.find((scene) => scene.id === sceneId);
}

export const WORK_CATEGORIES: WorkCategory[] = WORK_CATEGORY_SOURCE.map((category) => ({
  ...category,
  description: CATEGORY_DESCRIPTION[category.id] ?? "",
  scenes: category.scenes.map((scene) => {
    const copy = SCENE_COPY[scene.id];
    return {
      ...scene,
      description: copy?.description ?? "",
      question: copy?.question ?? "",
      starters: copy?.starters ?? [scene.prefill, scene.prefill, scene.prefill],
    };
  }),
}));
