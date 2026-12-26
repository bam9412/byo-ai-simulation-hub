// Enter in the board chat box. Shift+Enter keeps a newline. An IME confirm
// (isComposing, keyCode/which 229, or an open composition) must not send.

export type ChatEnterAction = "send" | "break" | "ignore" | "swallow";
export type ChatLineBreakAction = "send" | "allow" | "swallow" | "ignore";

export type EnterKeyState = {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
  /** True from compositionstart until compositionend. */
  composing: boolean;
  /** True for the rest of the turn after compositionend. Safari emits a plain Enter then. */
  trailing: boolean;
};

export function composerKeyCode(event: {
  keyCode?: number;
  which?: number;
  nativeEvent?: { keyCode?: number; which?: number };
}): number {
  return event.keyCode || event.nativeEvent?.keyCode || event.which || event.nativeEvent?.which || 0;
}

export function chatEnterAction(state: EnterKeyState): ChatEnterAction {
  if (state.key !== "Enter") return "ignore";
  if (state.isComposing || state.keyCode === 229 || state.composing) return "ignore";
  if (state.trailing) return "swallow";
  if (state.shiftKey) return "break";
  return "send";
}

export function chatLineBreakAction(state: {
  inputType: string;
  shiftEnter: boolean;
  composing: boolean;
  trailing: boolean;
}): ChatLineBreakAction {
  if (state.inputType !== "insertLineBreak" && state.inputType !== "insertParagraph") return "ignore";
  if (state.shiftEnter || state.composing) return "allow";
  if (state.trailing) return "swallow";
  return "send";
}
