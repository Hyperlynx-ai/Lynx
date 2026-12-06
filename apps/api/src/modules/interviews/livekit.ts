import { AccessToken, AgentDispatchClient, TrackSource } from "livekit-server-sdk"

/** The interview agent's dispatch name (services/interview-agent, ADR 0013). */
export const AGENT_NAME = "lynx-interviewer"

/** How long the candidate's token can be used to join (and rejoin) the room. */
export const TOKEN_TTL = "30m"

/**
 * What the API needs from LiveKit: send the agent to a room, and let the
 * candidate join it. Replaced by a fake in tests (no network).
 */
export interface LiveKitGateway {
  /** The WebSocket URL the browser connects to. */
  serverUrl: string
  /**
   * Dispatches the agent to `room` (LiveKit creates the room). The metadata
   * reaches only the agent: never put it in a participant's token, which the
   * browser can read.
   */
  dispatchAgent(room: string, metadata: string): Promise<void>
  /** A join token for the candidate: camera and microphone, no admin rights. */
  candidateToken(room: string, identity: string, name: string): Promise<string>
}

export function createLiveKitGateway(
  url: string,
  apiKey: string,
  apiSecret: string
): LiveKitGateway {
  // The server API speaks HTTPS on the same host as the WebSocket URL.
  const host = url.replace(/^wss:/, "https:").replace(/^ws:/, "http:")
  const dispatch = new AgentDispatchClient(host, apiKey, apiSecret)
  return {
    serverUrl: url,
    async dispatchAgent(room, metadata) {
      await dispatch.createDispatch(room, AGENT_NAME, { metadata })
    },
    async candidateToken(room, identity, name) {
      const token = new AccessToken(apiKey, apiSecret, { identity, name, ttl: TOKEN_TTL })
      token.addGrant({
        room,
        roomJoin: true,
        canPublish: true,
        // Camera and microphone only: no screen share.
        canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
        canSubscribe: true,
        // Proctoring events and captions travel as data (5.2, 5.6).
        canPublishData: true,
        canUpdateOwnMetadata: false,
      })
      return token.toJwt()
    },
  }
}
