package android.os;

// The test advances the one scheduled grace period explicitly.
public final class Handler {
  private Runnable pending;

  public boolean postDelayed(Runnable task, long millis) {
    if (pending != null || millis != 50) throw new AssertionError("Expected one 50 ms grace period");
    pending = task;
    return true;
  }

  public void removeCallbacks(Runnable task) {
    if (pending == task) pending = null;
  }

  public void expire() {
    Runnable task = pending;
    pending = null;
    if (task == null) throw new AssertionError("No grace period to expire");
    task.run();
  }

  public boolean idle() { return pending == null; }
}
