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
        how: "Post it for yourself, or post it and ask a voice in one step.",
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
        how: "Mark a code block as js and it gets a Run button. The code is kept away from your notebook and the network.",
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
        how: "The tray icon at the top counts them.",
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
        name: "Back up",
        how: "Writes a copy of everything to your profile folder.",
        ...{ path: "/settings", fragment: "maintenance" },
      },
    ],
  ],
];
