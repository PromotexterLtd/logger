(function() {
	"use strict";

	// v1.0.0: same interface and output as v0.0.x, rebuilt on winston 3.
	// Kept: console, daily log files (default + "-raw"), profile(), stats().
	// Removed: MongoDB, SNS and Loggly transports (unused, and the source of
	// most of the old version's security advisories). A config that still
	// enables them gets a one-time warning instead of a crash.

	var winston         = require('winston');
	var DailyRotateFile = require('winston-daily-rotate-file');
	var os              = require('os');
	var util            = require('util');
	var http            = require('http');

	var format = winston.format;

	// winston 3 ranks levels the other way round (0 = most severe), so the
	// numbers are reversed from v0.0.x; which messages pass a given level
	// threshold is unchanged.
	var LEVELS = {
		critical : 0,
		error    : 1,
		warn     : 2,
		info     : 3,
		debug    : 4,
		raw      : 5
	};
	var COLORS = {
		critical : 'bgRed',
		error    : 'red',
		warn     : 'magenta',
		info     : 'green',
		debug    : 'inverse',
		raw      : 'grey'
	};
	var RAW_LEVELS = { raw: 0 };
	var UNSUPPORTED = ['mongodb', 'sns', 'loggly'];
	var RESERVED_KEYS = { level: true, message: true, timestamp: true };

	winston.addColors(COLORS);

	// "appname=x, host=y, duration=1ms" — the meta suffix v0.0.x printed.
	function serializeMeta(info) {
		return Object.keys(info)
			.filter(function(k) { return !RESERVED_KEYS[k]; })
			.map(function(k) {
				var v = info[k];
				return k + '=' + (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
			})
			.join(', ');
	}

	// "2026-11-09T05:19:04.143Z - info: message appname=x, host=y"
	var line = format.printf(function(info) {
		var meta = serializeMeta(info);
		return info.timestamp + ' - ' + info.level + ': ' + info.message + (meta ? ' ' + meta : '');
	});

	function textFormat(colorize) {
		return colorize
			? format.combine(format.timestamp(), format.colorize(), line)
			: format.combine(format.timestamp(), line);
	}

	// v0.0.x file names: "<dirname>/<filename>.<YYYY-MM-DD>".
	function dailyFile(fileConf, filename, level, json) {
		return new DailyRotateFile({
			dirname       : fileConf.dirname,
			filename      : filename + '.%DATE%',
			datePattern   : 'YYYY-MM-DD',
			level         : level,
			maxFiles      : fileConf.maxFiles,
			maxSize       : fileConf.maxsize,
			zippedArchive : false,
			format        : json ? format.combine(format.timestamp(), format.json()) : textFormat(false)
		});
	}

	// How v0.0.x rendered a first argument that is not a string, when it is
	// the only argument: an Error prints its stack, anything else is inspected.
	function renderLone(message) {
		if (typeof message === 'string') {
			return message;
		}
		if (message instanceof Error) {
			return message.stack || String(message);
		}
		if (message !== null && typeof message === 'object') {
			return util.inspect(message);
		}
		return String(message);
	}

	//encapsulate winston logging
	var Logger = function() {

		var self      = this;
		var args      = Array.prototype.slice.call(arguments);
		self.hostname = os.hostname();
		self.appname  = (args.length > 0) ? args[0] : null;

		//options
		var conf = require('rc')('logger', {});
		self.conf = conf;

		self.default_logger = winston.createLogger({
			levels     : LEVELS,
			level      : 'raw',
			transports : [new winston.transports.Console({ level: 'raw', format: textFormat(true) })]
		});
		self.raw_logger = null;

		if (typeof conf.file === 'object' && conf.file !== null) {
			var base = (self.appname === null) ? conf.file.filename : conf.file.filename + '-' + self.appname.toLowerCase();
			var json = conf.file.json === true;

			self.default_logger.add(dailyFile(conf.file, base, conf.file.level || 'raw', json));

			self.raw_logger = winston.createLogger({
				levels     : RAW_LEVELS,
				level      : 'raw',
				transports : [dailyFile(conf.file, base + '-raw', 'raw', json)]
			});
		}

		var unsupported = UNSUPPORTED.filter(function(k) { return typeof conf[k] === 'object' && conf[k] !== null; });
		if (unsupported.length > 0) {
			self.default_logger.warn(
				'logger v1 no longer supports these .loggerrc sections; they are ignored: ' + unsupported.join(', '),
				{ appname: self.appname, host: self.hostname }
			);
		}

		function meta() {
			// read at call time: callers may change logger.appname after construction
			return { appname: self.appname, host: self.hostname };
		}

		// winston supports string interpolation. We don't need that
		// we just want to concat args
		self.log = function(level, message) {

			level    = String(level).toLowerCase();
			var more = Array.prototype.slice.call(arguments, 2);

			if (more.length > 0) {
				for (var i = 0; i < more.length; i++) {
					message = message + " " + JSON.stringify(more[i]);
				}
			} else {
				message = renderLone(message);
			}

			if (!Object.prototype.hasOwnProperty.call(LEVELS, level)) {
				throw new TypeError('logger: unknown level "' + level + '"');
			}

			if (level === 'raw' && self.raw_logger) {
				self.raw_logger.log('raw', message, meta());
			}
			self.default_logger.log(level, message, meta());

			// v0.0.x behaviour: follow every error/critical with a debug line
			// holding the stack trace of where it was logged.
			if (level === 'error' || level === 'critical') {
				self.log('debug', level.toUpperCase() + ':' + new Error().stack);
			}
		};

		Object.keys(LEVELS).forEach(function(e) {
			self[e] = function() {
				var args = [e];
				args = args.concat(Array.prototype.slice.call(arguments));
				self.log.apply(this, args);
			};
		});

		// First call starts a timer, second call logs "<msg> ... duration=Nms" at info.
		var timers = {};
		self.profile = function(tag, msg) {
			if (typeof msg === 'undefined') {
				msg = tag;
			}
			if (Object.prototype.hasOwnProperty.call(timers, tag)) {
				var m = meta();
				m.duration = (Date.now() - timers[tag]) + 'ms';
				delete timers[tag];
				self.default_logger.log('info', msg, m);
			} else {
				timers[tag] = Date.now();
			}
		};

		self.stats = function(obj) {
			if(typeof conf.magnesium !== 'object') {
				return;
			}
			conf = self.conf;
			var http_options = {
				method   : 'POST',
				hostname : conf.magnesium.host,
				path     : '/stats',
				port     : conf.magnesium.port

			};


			var body = {
				'api_key'    : conf.magnesium.api_key,
				'api_secret' : conf.magnesium.api_secret,
				'server'     : self.hostname,
				'stats'      : obj
			};


			http_options.headers =  {
				'Content-Type': 'application/json'
			};

			var req = http.request(http_options, function(res) {
				self.info('saved stats to magnesium', String(res));
			});

			req.on('error', function(e) {
				self.error("cannot send log stats", e);
			});


			req.write(JSON.stringify(body));
			req.end();
		};
	};

	// v0.0.x always ran a 1-second timer (for Loggly) whether or not Loggly was
	// configured, which kept every process that created a Logger alive. Kept so
	// no service starts exiting early after the upgrade.
	setInterval(function() {}, 1000);

	module.exports = Logger;
})();
