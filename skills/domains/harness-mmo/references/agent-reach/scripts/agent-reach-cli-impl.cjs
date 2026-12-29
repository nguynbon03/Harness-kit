#!/Users/nguynbon03/.gemini/config/skills/.venv/bin/python3.14
import sys
from agent_reach.cli import main
if __name__ == '__main__':
    sys.argv[0] = sys.argv[0].removesuffix('.exe')
    sys.exit(main())
