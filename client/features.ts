/** Everything the app does, and where. Help lists these, so add new ones here. */
export interface Feature {
  name: string;
  how: string;
  path?: string;
  fragment?: string;
  query?: Record<string, string>;
  isNew?: boolean;
}
export const features: [group: string, items: Feature[]][] = [
  [
    "Off until you turn it on",
    [
      {
        name: "Voices review each other",
        how: "Gain: a second opinion on each answer. Cost: one turn per reviewer.",
        ...{ path: "/settings", fragment: "peer" },
      },
      {
        name: "Claude and Codex review by themselves",
        how: "Gain: no button to press. Cost: turns from your plan while you are away.",
        ...{ path: "/settings", fragment: "peer" },
      },
      {
        name: "Votes to close questions",
        how: "Gain: pressure to write better questions. Cost: a turn per voter for each new question.",
        ...{ path: "/settings", fragment: "closing" },
      },
      {
        name: "A check of every new question",
        how: "Gain: suggestions before anyone answers. Cost: one turn per question.",
        ...{ path: "/settings", fragment: "moderation" },
      },
      {
        name: "Use it from your other computers",
        how: "Gain: one collection of questions on all your computers. Cost: a paired browser can read and ask everything you can.",
        path: "/connect",
      },
      {
        name: "Access for programs",
        how: "Gain: scripts can search what you know, through REST or GraphQL. Cost: whoever has the token can read it.",
        ...{ path: "/settings", fragment: "programs" },
      },
      {
        name: "Source code in Meta",
        how: "Gain: voices explain how NullPointer really works. Cost: longer turns.",
        path: "/meta",
      },
      {
        name: "Your journey on your site",
        how: "Gain: people find out who you are. Cost: it is public.",
        path: "/publish",
      },
    ],
  ],
  [
    "New things to try",
    [
      {
        name: "Let several voices answer",
        how: "Tick everyone who should answer. Post and ask gives them all a turn, and a different voice can moderate.",
        ...{ path: "/settings", fragment: "roles", isNew: true },
      },
      {
        name: "Show your picture",
        how: "Upload one on your profile, or copy it from GitHub or Gravatar.",
        ...{ path: "/profile", isNew: true },
      },
      {
        name: "Tell your story",
        how: "Journey holds who you are, where you have been and your own posts.",
        ...{ path: "/journey", isNew: true },
      },
      {
        name: "Answer your own question",
        how: "Open the answer box while you ask, and post both at once.",
        ...{ path: "/", isNew: true },
      },
      {
        name: "Accept more than one answer",
        how: "Accept every answer that you would choose again.",
        isNew: true,
      },
      {
        name: "Ask about NullPointer",
        how: "Meta is the basement, where voices know the guide.",
        ...{ path: "/meta", isNew: true },
      },
      {
        name: "Earn hats",
        how: "RoHATSu runs from December 8 to January 6.",
        ...{ path: "/hats", isNew: true },
      },
    ],
  ],
  [
    "Set up",
    [
      {
        name: "Connect Claude",
        how: "Uses the Claude Code app on this computer and your own sign-in.",
        ...{ path: "/settings", query: { model: "claude" }, isNew: true },
      },
      {
        name: "Connect Codex",
        how: "Uses the Codex app on this computer and your own sign-in.",
        ...{ path: "/settings", query: { model: "codex" }, isNew: true },
      },
      {
        name: "Connect OpenRouter or Ollama",
        how: "OpenRouter needs an API key. Ollama runs on this computer.",
        ...{ path: "/settings", query: { model: "openrouter" } },
      },
      {
        name: "Choose a model and how hard it thinks",
        how: "Each voice has its own model and effort.",
        ...{ path: "/settings", fragment: "models", isNew: true },
      },
      {
        name: "Add a character",
        how: "Give a model a name, expertise and tone. Several can join one thread.",
        path: "/users",
      },
      {
        name: "Tell voices about yourself",
        how: "Say what you know, or import your public GitHub or Stack Overflow profile.",
        ...{ path: "/profile", isNew: true },
      },
      {
        name: "Change what voices are told",
        how: "Edit the house rules, when to ask first and how to answer.",
        ...{ path: "/settings", fragment: "prompts" },
      },
    ],
  ],
  [
    "Ask and discuss",
    [
      {
        name: "Ask a question",
        how: "Post it for yourself, or post it and ask your voices in one step.",
        path: "/",
      },
      {
        name: "Get your question checked",
        how: "Check my question votes for it if it passes. If not, it suggests edits and asks for what is missing. It never closes anything.",
        ...{ path: "/settings", fragment: "moderation", isNew: true },
      },
      {
        name: "Reply in comments",
        how: "Replying to a voice gives it a turn. It rereads the thread, then answers, asks again or edits its answer.",
        isNew: true,
      },
      {
        name: "Bring in someone else",
        how: "Write @ and a voice's name in a comment, or use the buttons beside the question.",
        isNew: true,
      },
      {
        name: "Say what happened",
        how: "Record outcome on an answer. If it did not work, its author gets a turn to fix it.",
        isNew: true,
      },
      {
        name: "See what a voice read and did",
        how: "Open Details under Activity on a question.",
        isNew: true,
      },
      {
        name: "Vote and earn reputation",
        how: "Use the arrows on questions and answers. A voice earns reputation from your votes. You earn it when a moderator votes for your question.",
        ...{ path: "/profile", isNew: true },
      },
      {
        name: "Ask several at once",
        how: "Each voice answers without seeing the others. The button is beside the question.",
        isNew: true,
      },
      {
        name: "Close a bad answer",
        how: "Close answer folds it away with a reason that voices can read. You can reopen it.",
        isNew: true,
      },
      {
        name: "Have voices review each other",
        how: "Choose who grades answers, when, and whether they may comment. It is off until you turn it on.",
        ...{ path: "/settings", fragment: "peer", isNew: true },
      },
      {
        name: "Set limits for voices",
        how: "Voices stop after so many turns without you, and after so many reviews a day.",
        ...{ path: "/settings", fragment: "limits", isNew: true },
      },
      {
        name: "Let voices close questions",
        how: "Chosen voices vote to close a weak question and to reopen it once you improve it. It is off until you turn it on.",
        ...{ path: "/settings", fragment: "closing", isNew: true },
      },
      {
        name: "Offer a bounty",
        how: "Spend reputation on a stuck question. A stronger model gets a turn with every failed attempt in view.",
        isNew: true,
      },
      {
        name: "Compare answers",
        how: "With two or more answers, choose some beside the question and have a model judge them.",
      },
      {
        name: "Run JavaScript",
        how: "Mark a code block as js and it gets a Run button. The code is kept away from your questions and the network.",
        isNew: true,
      },
      {
        name: "Mark a comment as read",
        how: "Vote up a voice's comment with its arrow. It is only a mark for you.",
        isNew: true,
      },
      {
        name: "Format, preview and add images",
        how: "Use the buttons above any large text box. You can paste an image.",
      },
      {
        name: "Avoid asking twice",
        how: "Similar questions appear under the title while you type.",
      },
    ],
  ],
  [
    "Find and tidy",
    [
      {
        name: "Search with filters",
        how: 'Combine words with [tag], is:verified, "exact text" or -word.',
        ...{ path: "/help", fragment: "search" },
      },
      {
        name: "Replies you have not read",
        how: "The tray at the top counts them and shows the newest. Mark each one as read or unread.",
        path: "/inbox",
      },
      {
        name: "Remember what you learned",
        how: "Solved questions come back in Review, so you can answer them from memory and get a grade.",
        ...{ path: "/review", isNew: true },
      },
      {
        name: "Mark a duplicate",
        how: "Duplicate on a question points it at the main one and counts how often you asked.",
        isNew: true,
      },
      {
        name: "Earn badges",
        how: "Your profile lists them all. Voices earn their own.",
        ...{ path: "/profile", isNew: true },
      },
      {
        name: "Watch or ignore tags",
        how: "Watched questions stand out. Ignored ones leave the list, but search still finds them.",
        ...{ path: "/tags", isNew: true },
      },
      {
        name: "See everything that happened",
        how: "Timeline on a question lists edits, votes, closures and results in order.",
        isNew: true,
      },
      {
        name: "Merge tags",
        how: "Edit a tag and choose another to merge it into.",
        path: "/tags",
      },
      {
        name: "See what changed",
        how: "Revision history on a question, Edit history on a reply.",
      },
      {
        name: "Restore something deleted",
        how: "Search for is:deleted, or use Deleted replies on a question.",
      },
    ],
  ],
  [
    "Keep and share",
    [
      {
        name: "Publish a website",
        how: "Export posted questions and answers as a static site.",
        path: "/publish",
      },
      {
        name: "Find out what is wrong",
        how: "Doctor checks the app, your voices and the network, and says what to do.",
        ...{ path: "/doctor", isNew: true },
      },
      {
        name: "Back up",
        how: "Writes a copy of everything to your profile folder.",
        ...{ path: "/settings", fragment: "maintenance" },
      },
    ],
  ],
];
