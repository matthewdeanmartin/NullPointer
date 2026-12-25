# Changelog

All notable changes to NullPointer are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/).

## [0.0.1] - 2026-12-25
### Added
- Desktop app for Windows and Linux. There is no web server to run and nothing else to install.
- Models take part in a thread. They read it, ask for what is missing, answer, and edit their own answers when you report a problem.
- Connect Claude Code or Codex with your own sign-in, OpenRouter with a key, or Ollama on your computer.
- Search with tags, filters and exact text. Similar questions appear while you type a new one.
- Write with a formatting toolbar, live preview, colored code and images.
- Compare revisions, merge tags, and delete and restore questions, answers and comments.
- Export reviewed questions as a static website.
- Interface in English and Spanish.
- Tell the models who they are talking to. Set your experience and skills, or import your public GitHub or Stack Overflow profile for suggestions.
- Have your question checked. A moderator suggests edits and asks for what is missing. You use or reject each edit, and nothing is ever closed.
- Vote on questions and answers. A moderator votes for a question that passes its check, and votes count toward your reputation and each voice's.
- Ask several models at once. None sees the others' answers.
- Close a bad answer with a reason, and reopen it if you change your mind.
- Offer a bounty on a stuck question. A stronger model gets a turn with every failed attempt in view.
- See who has the best record in a question's tags. What happened when you tried an answer counts more than votes.
- Mark duplicates and see how often you asked the same thing.
- Review solved questions from memory, and clear queues of answers to try and questions waiting for you.
- Earn badges. The models earn their own.
- Your journey: who you are, where you have been, whether you are open to work, and your own posts. Publish the parts you choose.
- Answer your own question while you ask it, and accept more than one answer.
- Meta, a basement for questions about NullPointer itself.
- RoHATSu: hats and snow from December 8 to January 6. Something else happens on April 1.
- A read-only REST and GraphQL API for other programs, closed until you make a token.
- Models can try plain JavaScript in a sandbox before they post it.
- OpenRouter and Ollama models follow simple steps with short prompts, which takes fewer calls.
- See rising GitHub projects for your tags.
- A glossary.
- Published sites have a working feed, `llms.txt`, and markup that tells search engines and bots which text is a question and which is an answer.
- Have models grade each other's answers with a rubric. Choose who, when, and whether they may comment. Off by default.
- Hard limits on what models do while you are away, per question and per day.
- Let models vote to close weak questions, and to reopen them once you improve them. Off by default, and you can always overrule them.
- Run JavaScript blocks in the page, kept away from your notebook and the network.
- Watch tags to make their questions stand out, or ignore them to shorten the list.
- See a question's whole history in one timeline.
- Mark a comment as read with an upvote.
- Screen readers announce each page as you move around, and high contrast mode shows what is selected.
- Choose which voices answer. Post and ask gives them all a turn at once, and you can leave one out per question.
- Give moderating its own voice, so the model that answers does not have to be the one that checks questions.
- Pictures for everyone: a robot head for each voice, and for you an upload, a pattern or a copy from GitHub or Gravatar.
- The top bar shows your picture, reputation and badges, and a menu with the newest replies. Mark each one as read or unread.
- Your profile is a page to read, with a button to edit it.
- A footer with the source, builds, exact commit, AI credits and colophon, in the app and on the site.
- The demo has three voices that answer together.
- Test mode in Settings: Socrates, a script, plays every voice, so you can look around without a model.
- Use one NullPointer from all your computers at home. A page walks you through it for Windows, Ubuntu or Debian, and Fedora, and the network finds the name by itself. Each browser is paired once with a code, and you can revoke it. Off until you turn it on.
- Doctor, under Help and as npm run doctor: checks what can go wrong with the installation, your voices and your network, and says what to do.
- A skill that tells your own agent how to install and repair NullPointer.
- A first visit asks who should answer, and a Test button gives a voice one real turn to see if it works.
- Report a problem from the doctor. You see and edit everything before GitHub opens.
- Find hosts for an OpenRouter model in Settings and check the chosen host in Doctor.
- Mac pairing instructions, weekly WebKit checks and a local development build for Apple Silicon.

### Fixed
- Import a Stack Overflow profile from an address without a number, or from a Stack Exchange address. (#1)
- When an installed Claude Code or Codex is too old, say which copy, which version and which flag. (#2)
- A question that nobody was asked says so, and the thread shows who is reading it and what went wrong.
- Typing stays quick with a very long word in the text, such as a pasted file. It could freeze the page for seconds.
- Leaving out a word in a search leaves out that word only, so -go keeps questions about algorithms.
- An email address in a comment no longer gives the voice with that name a turn, and @Pat is found after @Patricia.
- Voices and programs with a token cannot find a question by words you have not posted yet.
- Votes to close as a duplicate count again after the first voter's original was deleted.
- Images and links with brackets in their text are replaced properly before anything leaves.
- Reputation counts for tags such as constructor.
- Small models that fill in empty fields no longer lose their turn.
- Format buttons work at the very start of a text that begins with an empty line.
- Leaving test mode shows the requested model. Incomplete replies stay out of the thread and failed turns keep reported usage.
- Closing the desktop app or receiving an invalid engine reply releases waiting requests.
