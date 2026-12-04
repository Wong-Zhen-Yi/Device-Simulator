"""Interactive prompt for the Device Preview command shell."""

import os
from pathlib import Path
import sys

_RESET = "\033[0m"
_CYAN = "\033[38;5;80m\033[1m"
_ACCENT = "\033[38;5;75m\033[1m"
_GRAY = "\033[38;5;245m"


def _ensure_private_file(path: Path) -> Path:
    """Create ``path`` if needed and restrict it to the owner (0600).

    History can hold URLs with query tokens, so other local users must not
    read it. New parent directories are created owner-only; existing ones
    are left alone because a caller-chosen location may be shared, such as /tmp.
    """
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(path, os.O_CREAT | os.O_APPEND | os.O_WRONLY, 0o600)
    os.close(fd)
    os.chmod(path, 0o600)
    return path


def _prepare_private_history(hist_dir: Path) -> Path:
    """Create the default history directory (0700) and file (0600)."""
    hist_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(hist_dir, 0o700)
    return _ensure_private_file(hist_dir / "history")


class ReplSkin:
    """Banner, prompt, and private history for the command shell."""

    def __init__(self, software: str, version: str = "0.0.0",
                 history_file: str | None = None):
        self.software = software.lower().replace("-", "_")
        self.version = version
        self.skill_path = Path(__file__).resolve().parent.parent / "skills" / "SKILL.md"
        if history_file is None:
            hist_dir = Path.home() / f".cli-anything-{self.software}"
            self.history_file = str(_prepare_private_history(hist_dir))
        else:
            self.history_file = str(_ensure_private_file(Path(history_file).expanduser()))
        self._color = (not os.environ.get("NO_COLOR")
                       and hasattr(sys.stdout, "isatty") and sys.stdout.isatty())

    def _c(self, code: str, text: str) -> str:
        return f"{code}{text}{_RESET}" if self._color else text

    def print_banner(self):
        print(f"{self._c(_CYAN, '◆')}  {self._c(_ACCENT, self.software)} "
              f"{self._c(_GRAY, f'v{self.version}')}")
        if self.skill_path.is_file():
            print(self._c(_GRAY, f"   Skill: {self.skill_path}"))
        print(self._c(_GRAY, "   Type help for commands, quit to exit"))
        print()

    def print_goodbye(self):
        print(self._c(_GRAY, "Goodbye!"))

    def create_prompt_session(self):
        """Return a prompt_toolkit session with history, or None without it."""
        try:
            from prompt_toolkit import PromptSession
            from prompt_toolkit.auto_suggest import AutoSuggestFromHistory
            from prompt_toolkit.history import FileHistory
            from prompt_toolkit.styles import Style
        except ImportError:
            return None
        style = Style.from_dict({"icon": "#5fdfdf bold", "software": "#5fafff bold",
                                 "arrow": "#808080"})
        return PromptSession(history=FileHistory(self.history_file),
                             auto_suggest=AutoSuggestFromHistory(), style=style,
                             enable_history_search=True)

    def get_input(self, session) -> str:
        if session is None:
            prompt = f"{self._c(_CYAN, '◆')} {self._c(_ACCENT, self.software)} ❯ "
            return input(prompt).strip()
        from prompt_toolkit.formatted_text import FormattedText
        tokens = [("class:icon", "◆ "), ("class:software", self.software),
                  ("class:arrow", " ❯ ")]
        return session.prompt(FormattedText(tokens)).strip()
