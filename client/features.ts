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
        how: "Check my question suggests edits and asks for what is missing. It never closes anything.",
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
        name: "Compare answers",
        how: "With two or more answers, choose some beside the question and have a model judge them.",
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
