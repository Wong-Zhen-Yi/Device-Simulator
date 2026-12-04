"""Click entry point for the Device Preview harness."""

import functools
import json
from pathlib import Path
import shlex
import sys

import click

from cli_anything.device_simulator import __version__
from cli_anything.device_simulator.core import capture as captures
from cli_anything.device_simulator.utils.device_simulator_backend import (
    Backend, BackendError, RenderOptions,
)
from cli_anything.device_simulator.utils.repl_skin import ReplSkin


def emit(data, human):
    if click.get_current_context().find_root().params["json_output"]:
        click.echo(json.dumps(data, ensure_ascii=False))
    else:
        click.echo(human)


def backend():
    return Backend(click.get_current_context().find_root().params["source"])


def viewport_options(function):
    """Add the device emulation options and pass them on as ``options``."""
    decorators = [
        click.option("--device", help="Profile name from device list."),
        click.option("--landscape", is_flag=True, help="Use landscape orientation."),
        click.option("--appearance", type=click.Choice(["light", "dark"]),
                     default="light", show_default=True),
        click.option("--reduced-motion", type=click.Choice(["no-preference", "reduce"]),
                     default="no-preference", show_default=True),
        click.option("--locale", help="Browser locale, such as en-US."),
        click.option("--timezone", help="Timezone ID, such as America/Los_Angeles."),
    ]

    # wraps() also carries over options that inner decorators already attached.
    @functools.wraps(function)
    def wrapper(device, landscape, appearance, reduced_motion, locale, timezone, **kwargs):
        options = RenderOptions(device, landscape, appearance, reduced_motion, locale, timezone)
        return function(options=options, **kwargs)

    for decorator in reversed(decorators):
        wrapper = decorator(wrapper)
    return wrapper


def capture_options(function):
    function = click.option("--full-page", is_flag=True,
                            help="Capture the whole scrollable page.")(function)
    return click.option("--retina", is_flag=True,
                        help="Capture at the device pixel ratio instead of CSS pixels.")(function)


@click.group(invoke_without_command=True)
@click.option("--json", "json_output", is_flag=True, help="Emit JSON results.")
@click.option("--source", type=click.Path(file_okay=False, path_type=Path),
              envvar="DEVICE_SIMULATOR_ROOT", help="Device Preview checkout directory.")
@click.version_option(__version__, prog_name="cli-anything-device-simulator")
@click.pass_context
def cli(ctx, json_output, source):
    """List iPhone profiles and render Device Preview viewport captures."""
    if ctx.invoked_subcommand is None:
        ctx.invoke(repl)


@cli.group()
def device():
    """Discover device profiles."""


@device.command("list")
@click.option("--details", is_flag=True,
              help="Include screen size, cutout, safe areas, and scale factor.")
def list_devices(details):
    """List iPhone profiles available in the checkout."""
    specs = backend().list_devices()
    names = [spec["name"] for spec in specs]
    if details:
        rows = [f"{spec['name']}  {spec['viewport']['width']}x{spec['viewport']['height']}"
                f"  @{spec['deviceScaleFactor']}x  {spec['cutout']}" for spec in specs]
        emit({"devices": specs}, "\n".join(rows))
    else:
        emit({"devices": names}, "\n".join(names))


@cli.group()
def preview():
    """Open a preview or export a WebKit viewport image."""


@preview.command("open")
@click.argument("url")
@viewport_options
def open_window(url, options):
    """Open a desktop preview and wait for the window to close."""
    result = backend().open(url, options)
    emit(result, f"Closed {result.get('label', 'preview')}.")


@preview.command()
@click.argument("url")
@click.argument("output", type=click.Path(dir_okay=False, path_type=Path))
@click.option("--overwrite", is_flag=True, help="Replace an existing output file.")
@viewport_options
@capture_options
def screenshot(url, output, overwrite, options, retina, full_page):
    """Render URL headlessly and save a viewport PNG."""
    result = captures.screenshot(backend(), url, output, overwrite, options,
                                 retina=retina, full_page=full_page)
    emit(result, result["output"])


@preview.command()
def recipes():
    """List supported preview bundle recipes."""
    emit({"recipes": [{"name": captures.RECIPE, "artifacts": ["image/png"]}]},
         "viewport  Native WebKit viewport PNG")


@preview.command("capture")
@click.argument("url")
@click.option("--recipe", type=click.Choice([captures.RECIPE]), default=captures.RECIPE)
@click.option("--root", type=click.Path(file_okay=False, path_type=Path),
              help="Override the preview bundle storage root.")
@viewport_options
@capture_options
def capture_bundle(url, recipe, root, options, retina, full_page):
    """Render URL and publish a fresh viewport bundle."""
    manifest = captures.capture(backend(), url, root, options,
                                retina=retina, full_page=full_page)
    emit(manifest, manifest["_bundle_dir"])


@preview.command("latest")
@click.option("--recipe", type=click.Choice([captures.RECIPE]), default=captures.RECIPE)
@click.option("--root", type=click.Path(file_okay=False, path_type=Path),
              help="Override the preview bundle storage root.")
def latest_bundle(recipe, root):
    """Read the newest published viewport bundle."""
    manifest = captures.latest(root)
    emit(manifest, manifest["_bundle_dir"])


@cli.command()
@click.pass_context
def repl(ctx):
    """Enter the command shell. Use exit or quit to leave."""
    if ctx.obj == "repl":
        raise click.UsageError("Already in the command shell.")
    settings = ctx.find_root().params
    interactive = sys.stdin.isatty() and sys.stdout.isatty()
    skin = None
    if interactive and not settings["json_output"]:
        skin = ReplSkin("device-simulator", version=__version__)
        skin.print_banner()
        prompt = skin.create_prompt_session()
    while True:
        try:
            line = skin.get_input(prompt) if skin else input()
        except (EOFError, KeyboardInterrupt):
            break
        try:
            args = shlex.split(line)
        except ValueError as exc:
            report_error(str(exc), settings["json_output"])
            continue
        if args in (["exit"], ["quit"]):
            break
        if args == ["help"]:
            args = ["--help"]
        if args:
            run(args, default_map=settings, obj="repl")
    if skin:
        skin.print_goodbye()


def report_error(message, json_output, code="ERROR"):
    if json_output:
        click.echo(json.dumps({"error": message, "code": code}), err=True)
    else:
        click.echo(f"Error: {message}", err=True)


def run(args, **kwargs):
    settings = kwargs.get("default_map", {})
    json_output = settings.get("json_output", False)
    try:
        # Parse the root options only, stopping before the subcommand.
        with cli.make_context("cli-anything-device-simulator", list(args),
                              resilient_parsing=True, **kwargs) as context:
            json_output = context.params.get("json_output", json_output)
        cli.main(args=args, prog_name="cli-anything-device-simulator",
                 standalone_mode=False, **kwargs)
    except click.ClickException as exc:
        report_error(exc.format_message(), json_output, "USAGE")
        return exc.exit_code
    except BackendError as exc:
        report_error(str(exc), json_output, exc.code)
        return 1
    except (RuntimeError, OSError, click.Abort) as exc:
        report_error(str(exc) or "Aborted.", json_output)
        return 1
    return 0


def main():
    raise SystemExit(run(sys.argv[1:]))


if __name__ == "__main__":
    main()
