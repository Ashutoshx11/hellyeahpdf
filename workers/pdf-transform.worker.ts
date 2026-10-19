import { documentError, hasJobIdentity, type PdfJobEvent } from "../lib/document-runtime/contracts.ts"
import { executePdfJob } from "../lib/document-runtime/operations/execute-pdf-job.ts"

// Deliberately no DOM or React imports. The engine and all parsed PDF handles live here.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  postMessage: (event: PdfJobEvent | { kind: "invalid-request" }) => void
}

scope.onmessage = async ({ data }) => {
  try {
    const result = await executePdfJob(data, (event) => scope.postMessage(event))
    scope.postMessage(result)
  } catch (error) {
    if (hasJobIdentity(data)) {
      scope.postMessage({ jobId: data.jobId, sessionId: data.sessionId, revision: data.revision, kind: "error", error: documentError(error) })
    } else {
      scope.postMessage({ kind: "invalid-request" })
    }
  }
}
