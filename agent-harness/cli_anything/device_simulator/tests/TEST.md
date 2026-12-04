# Device-Simulator test plan

- `test_core.py` covers backend path discovery, native argument construction,
  subprocess failure handling, and basic PNG metadata validation with synthetic inputs.
- `test_full_e2e.py` covers the installed command's help, profile discovery,
  native input failures, PNG export and overwrite behavior, bundle capture and
  read-only latest lookup, and scripted REPL use.

A local loopback HTTP fixture serves a mobile page with a media-query-dependent
stylesheet. Tests exercise the actual Node Device Preview CLI and WebKit. They
verify PNG structure, device dimensions, server-observed user agent, output
metadata, and that lookup performs no HTTP requests. Tests run with temporary
files and require the installed command in release mode.

## Results

The wheel was installed in an isolated Python environment and tested from
outside the checkout with `CLI_ANYTHING_FORCE_INSTALLED=1 python -m pytest -v --tb=no`.
All 12 tests passed. The existing Node suite also passed all 11 tests with
`npm test`.

The browser tests were headless. Desktop-window interaction, native iOS,
remote targets, and the optional cli-hub consumer were outside verification.

```text
============================= test session starts ==============================
platform linux -- Python 3.14.4, pytest-9.2.0, pluggy-1.7.0 -- /tmp/device-simulator-cli.d1imZL/venv/bin/python
cachedir: .pytest_cache
rootdir: /home/wong2014/Documents/GitHub/Device-Simulator/agent-harness
collecting ... collected 12 items

../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_core.py::test_explicit_source PASSED [  8%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_core.py::test_native_arguments PASSED [ 16%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_core.py::test_native_failure PASSED [ 25%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_core.py::test_png_header[393-659] PASSED [ 33%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_core.py::test_png_header[0-659] PASSED [ 41%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_core.py::test_non_png PASSED [ 50%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_full_e2e.py::TestCLISubprocess::test_help PASSED [ 58%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_full_e2e.py::TestCLISubprocess::test_devices PASSED [ 66%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_full_e2e.py::TestCLISubprocess::test_invalid_target PASSED [ 75%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_full_e2e.py::TestCLISubprocess::test_screenshot PASSED [ 83%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_full_e2e.py::TestCLISubprocess::test_bundle PASSED [ 91%]
../../home/wong2014/Documents/GitHub/Device-Simulator/agent-harness/cli_anything/device_simulator/tests/test_full_e2e.py::TestCLISubprocess::test_repl PASSED [100%]

============================== 12 passed in 4.87s ==============================
```
