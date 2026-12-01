// Jest setup: suites send many chat messages as one user within a minute.
// The burst-limit test sets CHAT_MESSAGES_PER_MINUTE back to 6 itself.
process.env.CHAT_MESSAGES_PER_MINUTE = process.env.CHAT_MESSAGES_PER_MINUTE || '1000';
