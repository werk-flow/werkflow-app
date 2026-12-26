// A single-line field keeps what was typed while the app lagged (werk-flow/werkflow-planning#1327).
//
// After each letter React Native compares the field with its own copy and writes the copy back when
// they differ. Its copy of the first letter lacks attributes the field adds a moment later, so it
// always differs. Letters that arrive during that needless write are lost. A single-line field has
// one style, which UIKit applies to the whole text, so here only the letters count.
//
// React Native ships compiled, so a patch in patches/ would not reach the app.
// src/text-field-letters.test.ts fails when an update changes the code this relies on.
#import <UIKit/UIKit.h>
#import <objc/runtime.h>

@interface TextFieldLetters : NSObject
@end

@implementation TextFieldLetters

+ (void)load
{
  SEL selector = NSSelectorFromString(@"_textOf:equals:");
  Method method = class_getInstanceMethod(NSClassFromString(@"RCTTextInputComponentView"), selector);
  if (!method) return;
  BOOL (*compare)(id, SEL, NSAttributedString *, NSAttributedString *) = (void *)method_getImplementation(method);
  id lettersOnly = ^BOOL(UIView *view, NSAttributedString *copy, NSAttributedString *shown) {
    if ([[view valueForKey:@"_backedTextInputView"] isKindOfClass:UITextField.class])
      return [copy.string isEqualToString:shown.string];
    return compare(view, selector, copy, shown);
  };
  method_setImplementation(method, imp_implementationWithBlock(lettersOnly));
}

@end
