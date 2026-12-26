import assert from "node:assert/strict";
import test from "node:test";
import { chatEnterAction, chatLineBreakAction, composerKeyCode } from "./chat-input";

const plain = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13, composing: false, trailing: false };

test("enter sends and shift+enter inserts a newline", () => {
  assert.equal(chatEnterAction(plain), "send");
  assert.equal(chatEnterAction({ ...plain, shiftKey: true }), "break");
  assert.equal(chatEnterAction({ ...plain, key: "a", keyCode: 65 }), "ignore");
});

test("ime composition does not send", () => {
  assert.equal(chatEnterAction({ ...plain, isComposing: true }), "ignore");
  assert.equal(chatEnterAction({ ...plain, keyCode: 229, isComposing: false }), "ignore");
  assert.equal(chatEnterAction({ ...plain, composing: true, keyCode: 13, isComposing: false }), "ignore");
  assert.equal(chatEnterAction({ ...plain, shiftKey: true, isComposing: true }), "ignore");
});

test("safari's trailing enter after composition is swallowed", () => {
  assert.equal(chatEnterAction({ ...plain, trailing: true }), "swallow");
  assert.equal(chatEnterAction({ ...plain, trailing: true, shiftKey: true }), "swallow");
});

test("a virtual-keyboard line break sends unless it is shift or ime", () => {
  assert.equal(chatLineBreakAction({ inputType: "insertLineBreak", shiftEnter: false, composing: false, trailing: false }), "send");
  assert.equal(chatLineBreakAction({ inputType: "insertParagraph", shiftEnter: false, composing: false, trailing: false }), "send");
  assert.equal(chatLineBreakAction({ inputType: "insertLineBreak", shiftEnter: true, composing: false, trailing: false }), "allow");
  assert.equal(chatLineBreakAction({ inputType: "insertLineBreak", shiftEnter: false, composing: true, trailing: false }), "allow");
  assert.equal(chatLineBreakAction({ inputType: "insertLineBreak", shiftEnter: false, composing: false, trailing: true }), "swallow");
  assert.equal(chatLineBreakAction({ inputType: "insertText", shiftEnter: false, composing: false, trailing: false }), "ignore");
  assert.equal(chatLineBreakAction({ inputType: "insertCompositionText", shiftEnter: false, composing: false, trailing: false }), "ignore");
});

test("key code 229 is read from keyCode or which, including the native event", () => {
  assert.equal(composerKeyCode({ keyCode: 229 }), 229);
  assert.equal(composerKeyCode({ keyCode: 0, which: 229 }), 229);
  assert.equal(composerKeyCode({ keyCode: 0, nativeEvent: { keyCode: 229 } }), 229);
  assert.equal(composerKeyCode({ keyCode: 13, which: 229 }), 13);
  assert.equal(composerKeyCode({}), 0);
});
