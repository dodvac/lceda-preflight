#!/usr/bin/env node
// 命令行入口：只负责把参数交给 src/cli.js，并把返回码写入退出码
import { main } from '../src/cli.js';

const code = await main(process.argv.slice(2));
process.exitCode = code;
