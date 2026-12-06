"""Entry point of the Lynx interview agent (LiveKit Agents worker).

    uv run python agent.py dev     # local, with a LiveKit server (see AGENTS.md)
    uv run python agent.py start   # production (LiveKit Cloud runs this)

Explicit dispatch only: apps/api sends the agent to an interview's room with
the interview's id and key (ADR 0013).
"""

from dotenv import load_dotenv
from livekit.agents import AgentServer, JobContext, cli

from interview_agent.config import AGENT_NAME
from interview_agent.session import run_interview

load_dotenv(".env.local")

server = AgentServer()


@server.rtc_session(agent_name=AGENT_NAME)
async def interview(ctx: JobContext) -> None:
    await run_interview(ctx)


if __name__ == "__main__":
    cli.run_app(server)
