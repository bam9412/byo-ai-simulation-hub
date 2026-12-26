// Make a salted scrypt hash for CANYON_SECRET_PIN_HASH (default) or another variable (--var NAME)
// without putting the PIN on the command line or in shell history.
import { hashPin } from "../lib/canyonHub/secretPin";

async function readHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(prompt);
  if (!stdin.isTTY) {
    let data = "";
    for await (const chunk of stdin) data += chunk;
    return data.split(/\r?\n/)[0];
  }
  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (ch: string) => {
      if (ch === "\r" || ch === "\n") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off("data", onData);
        process.stdout.write("\n");
        resolve(value);
      } else if (ch === "\u0003") {
        process.exit(130);
      } else if (ch === "\u007f" || ch === "\b") {
        value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const varIdx = process.argv.indexOf("--var");
  const varName =
    varIdx >= 0 && process.argv[varIdx + 1] && /^[A-Z0-9_]+$/.test(process.argv[varIdx + 1])
      ? process.argv[varIdx + 1]
      : "CANYON_SECRET_PIN_HASH";
  const label = varName === "CANYON_SHELL_PIN_HASH" ? "New shell PIN (hidden): " : "New secret-room PIN (hidden): ";
  const pin = await readHidden(label);
  if (pin.length < 4 || pin.length > 64) {
    console.error("hash-pin: PIN must be 4 to 64 characters");
    process.exit(1);
  }
  console.log(varName + "=" + hashPin(pin));
}

main().catch((err) => {
  console.error("hash-pin: " + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
