  test('always counts standby on site, and other standby exactly where the rule counts it', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('on_site', 'remote', 'unspecified', undefined),
        fc.boolean(),
        (context, counts) => {
          expect(standbyIsWorkingTime(context, counts)).toBe(context === 'on_site' || counts);
        },
      ),
    );
  });
