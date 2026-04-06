#!/usr/bin/env node

/**
 * insurance-eligibility-fsm
 * 医保资格状态机实时追踪系统 - CLI 入口
 *
 * 使用方式:
 *   npx ts-node src/index.ts status P00001
 *   npx ts-node src/index.ts list --status VERIFIED
 *   npx ts-node src/index.ts alert --level WARNING
 *   npx ts-node src/index.ts stats
 */

// Re-export CLI from cli module
import { main } from './cli/index.js';

// Run CLI
main().catch((error) => {
  console.error('[错误]', error);
  process.exit(1);
});
