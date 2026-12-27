// Vendored from TauricResearch/TradingAgents@d25ed9596a62 src/contracts/limits.ts: types removed, otherwise unchanged.
export const REQUEST_MS = {
    tauric: 30_000,
    polymarket: 10_000,
    yahoo: 30_000,
    modelProbe: 5_000,
    signIn: 30_000,
    updateCheck: 3_000,
    updateDownload: 600_000,
    updateStart: 30_000,
    runtimeDownload: 300_000
};
export const ANSWER_BYTES = 16_777_216;
export const MODEL = {
    retryMs: [
        1_000,
        2_000
    ],
    stepOutputTokens: 32_768,
    defaultOutputTokens: 8_192,
    finalOutputTokens: 16_384,
    finalGraceMs: 120_000,
    finalSteps: 5,
    fallbackContextWindow: 32_768,
    stallMs: 600_000
};
export const CALLS = {
    atOnce: 4,
    perStep: 16,
    turnDataCalls: 6,
    resultChars: 12_000,
    screenPages: 20,
    textChars: 10_000,
    briefChars: 4_000,
    agentTitleChars: 60,
    briefRecords: 8,
    subagentsStopMs: 10_000,
    marketsPerEvent: 3,
    marketSearchPage: 20,
    longFieldChars: 1_500,
    sectionHeadroomChars: 1_500,
    symbolCandidates: 10,
    seriesCandidates: 5,
    instrumentMatches: 10
};
export const CONTEXT = {
    charsPerToken: 2,
    savedCharsPerToken: 4,
    marginTokens: 2_048,
    minElidedChars: 400,
    summaryTokens: 8_192,
    summaryMs: 120_000,
    argumentChars: 300,
    transcriptSlackChars: 64,
    shortenSlackChars: 100,
    retryWindowShare: 0.8
};
export const MEMORY = {
    noteChars: 300,
    instrumentChars: 20,
    horizonChars: 60,
    thesisChars: 1_200,
    notesInContext: 40,
    notesContextChars: 4_000,
    recallSame: 5,
    recallOther: 3,
    recallChars: 6_000,
    settlementsPerRecall: 3,
    lessonTokens: 1_024,
    lessonMs: 60_000,
    giveUpDays: 45,
    gapPatienceDays: 30,
    appendWaitMs: 10_000,
    appendPollMs: 50
};
export const SYNC = {
    chunkBytes: 1_000_000,
    retryMs: [
        2_000,
        10_000,
        60_000
    ],
    drainMs: 10_000,
    stopWaitMs: 5_000,
    listedPages: 5
};
export const EVIDENCE = {
    recordBytes: 1_048_576,
    sessionBytes: 16 * 1_048_576,
    lineBytes: SYNC.chunkBytes - 4_096,
    previewChars: 600
};
export const SIGN_IN = {
    refreshMarginSeconds: 300,
    retryAfterSeconds: 60,
    lockWaitMs: 30_000,
    browserMs: 600_000,
    assumedTokenSeconds: 3_600,
    clockLeewaySeconds: 5,
    lockPollMs: 100,
    callbackCloseMs: 1_000
};
export const KEYS = {
    minChars: 8,
    scrubMinChars: 4
};
export const EVALS = {
    judgeOutputTokens: 8_192,
    judgeResultChars: CALLS.resultChars,
    judgeResultsChars: 600_000
};
export const SKILL_FILE_BYTES = 262_144;
export const AGENT_FILE_STEPS = {
    default: 15,
    max: 30
};
export const UPDATES = {
    checkEveryMs: 86_400_000,
    answerBytes: 1_048_576,
    executableBytes: 536_870_912,
    sumsBytes: 65_536
};
export const APP = {
    leaveGraceMs: 2_000,
    pasteQuietMs: 250,
    spinnerMs: 80,
    clipboardTerminalBytes: 100_000,
    clipboardToolMs: 2_000
};
export const SESSIONS = {
    listed: 50,
    replayTurns: 20,
    headBytes: 8_192
};
export const DEFAULT_LIMITS = {
    question: {
        steps: 30
    },
    agents: {},
    output: {
        stepTokens: MODEL.stepOutputTokens,
        finalTokens: MODEL.finalOutputTokens
    },
    modelStallMs: MODEL.stallMs
};
export const AGENT_NAME_PATTERN = /^[a-z][a-z0-9_-]{1,39}$/;
export function questionReserve(limits) {
    return Math.floor(Math.min(MODEL.finalGraceMs, (limits.question.timeMs ?? 0) / 4));
}
export const SCREEN = {
    offCalendarDays: 183,
    lengthDays: 30
};
export const PORTFOLIO = {
    holdings: 20,
    weightSumTolerance: 1e-9,
    varianceTolerance: 1e-12,
    frontierPoints: 10
};
export const OPTIMIZER = {
    activeSetIterations: 1_000,
    riskParitySweeps: 10_000,
    tolerance: 1e-13,
    searchSteps: 60,
    endTolerance: 1e-10,
    shareTolerance: 1e-8
};
export const INDICATORS = {
    perCall: 6,
    maxPeriod: 250,
    events: 10,
    tail: 10
};
