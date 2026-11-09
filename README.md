# logger

Small wrapper around [winston](https://github.com/winstonjs/winston) used by the PT3 services.

```js
var Logger = require('logger');
var logger = new Logger('myapp');

logger.info('hello', 'x', [1, 2, 3]);   // extra args are JSON.stringify'd and appended
logger.error(err);                      // an Error on its own prints its stack
logger.profile('job'); /* ... */ logger.profile('job', 'job finished'); // adds duration=Nms
```

Levels, most to least severe: `critical`, `error`, `warn`, `info`, `debug`, `raw`.

Output format (console is colourised):

    2026-11-09T05:19:04.143Z - info: hello "x" [1,2,3] appname=myapp, host=web-1

## Configuration

Read with [rc](https://github.com/dominictarr/rc) under the name `logger`, e.g. a `.loggerrc` in the working directory (see `.loggerrc-sample`).

- Console logging is always on.
- `file` writes daily files `<dirname>/<filename>-<appname>.<YYYY-MM-DD>` (all levels from `level` up) and `<filename>-<appname>-raw.<YYYY-MM-DD>` (`raw` only). Options: `dirname`, `filename`, `level`, `json`, optional `maxFiles`, `maxsize`.
- `magnesium` enables `logger.stats(obj)`.

## v1.0.0

Rebuilt on winston 3 (Node 18+) with the same API and output as 0.0.x. The `mongodb`, `sns` and `loggly` transports were removed: they were unused and pulled in most of the old version's security advisories. A `.loggerrc` that still has those sections logs a one-time warning and otherwise works.

File rotation is handled by `winston-daily-rotate-file`, which may keep a small hidden `.<hash>-audit.json` next to the log files to track rotated files.
