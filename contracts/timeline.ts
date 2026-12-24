/** One thing that happened to a question. No author means you. */
export interface Happening {
  at: string;
  kind: keyof typeof happenings;
  who: string | null;
  post: string | null;
  /** A reason, result, score or first words, depending on the kind. */
  detail: string;
}
/** What the page calls each kind. */
export const happenings = {
  revision: "Posted a revision",
  answer: "Answered",
  comment: "Commented",
  edit: "Edited a post",
  suggestion: "Suggested an edit",
  outcome: "Recorded an outcome",
  bounty: "Offered a bounty",
  recall: "Answered from memory",
  vote: "Voted",
  accept: "Accepted an answer",
  unaccept: "Unaccepted an answer",
  closeAnswer: "Closed an answer",
  reopenAnswer: "Reopened an answer",
  close: "Closed the question",
  reopen: "Reopened the question",
  duplicate: "Marked as a duplicate",
  unique: "Marked as not a duplicate",
  award: "Awarded a bounty",
  delete: "Deleted",
  restore: "Restored",
  passed: "Passed the check and voted up",
  withdrawn: "Withdrew an upvote",
  closeVote: "Voted to close",
  openVote: "Voted to keep it open",
  peer: "Graded an answer",
  limit: "Stopped the voices at a limit",
} as const;
/** Details that are a key to translate. The rest are shown as written. */
export const detailKey = (h: Happening) =>
  ({
    outcome: h.detail,
    closeAnswer: "close-" + h.detail,
    close: "question-" + h.detail,
    closeVote: "question-" + h.detail,
  })[h.kind as string];
