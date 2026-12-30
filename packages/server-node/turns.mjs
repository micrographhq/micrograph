/** Lets `count` callers go at once. Each gets a function to call when done. Others wait in line, up to `most` ms, and then get `late()` as an error. */
export function createTurns(count, most, late) {
  const line = new Set();
  const done = () => {
    const [first] = line;
    if (!first) return void count++;
    line.delete(first);
    first();
  };
  return () => new Promise((resolve, reject) => {
    if (count) {
      count--;
      return resolve(done);
    }
    const timer = most && setTimeout(() => {
      line.delete(go);
      reject(late());
    }, most);
    const go = () => {
      clearTimeout(timer);
      resolve(done);
    };
    line.add(go);
  });
}
