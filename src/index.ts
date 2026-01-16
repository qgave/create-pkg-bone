#!/usr/bin/env node
import { cac } from 'cac'
import { createProject } from './scaffold.js'

const cli = cac('create-pkg-bone')

cli
    .command('[name]', 'Create a new TypeScript library')
    .option('-t, --target <target>', 'Target environment (node, browser, isomorphic)')
    .option('--vitest', 'Include Vitest for testing')
    .option('--git', 'Initialize git repository')
    .option('--public', 'Set npm package access to public')
    .option('-f, --force', 'Overwrite target directory')
    .action(createProject)

cli.help()
cli.version(process.env.CLI_VERSION || '0.0.0')
cli.parse()
