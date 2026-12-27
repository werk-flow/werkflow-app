import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

// The module replaces a method of React Native by its name, so a rename would switch it off without a word.
test('React Native still compares and writes a field the way modules/text-field-letters relies on', async () => {
  const reactNative = dirname(Bun.resolveSync('react-native/package.json', import.meta.dir));
  const field = 'React/Fabric/Mounting/ComponentViews/TextInput/RCTTextInputComponentView.mm';
  const source = await Bun.file(join(reactNative, field)).text();
  for (const line of [
    '@implementation RCTTextInputComponentView {',
    '> *_backedTextInputView;',
    '- (BOOL)_textOf:(NSAttributedString *)newText equals:(NSAttributedString *)oldText',
    'if ([self _textOf:attributedString equals:_backedTextInputView.attributedText]) {\n    return;',
  ])
    expect(source, 'If React Native no longer rewrites equal text, delete the module').toContain(line);
});
