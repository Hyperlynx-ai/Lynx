/**
 * Data-handling switches that depend on our current limitations
 * (docs/known-limitations.md).
 */

/**
 * Policy AI-02: on a free AI key people must only send test data (the sample
 * CV), never their real CV. The key has been a paid one since 2027-01-02, so
 * the notices are off. Set to true again if the AI ever runs on a free key.
 */
export const AI_TEST_DATA_ONLY = false

/** The fictional sample CV people can download and upload instead of their own. */
export const SAMPLE_CV_PATH = "/samples/hyperlynx-sample-cv.pdf"
