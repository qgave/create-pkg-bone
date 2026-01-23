import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import fs from 'fs-extra'
import prompts from 'prompts'
import { dim, green, red, bold } from 'kleur/colors'
import { getLatestVersion, getLicense, LICENSES, LicenseType } from './utils.js'

interface ScaffoldOptions {
    target?: string
    vitest?: boolean
    git?: boolean
    force?: boolean
    public?: boolean
}

interface ProjectConfig {
    name: string
    dir: string
    target: 'node' | 'browser' | 'isomorphic'
    vitest: boolean
    testEnv: 'node' | 'jsdom' | 'happy-dom'
    description: string
    author: string
    license: LicenseType
    initGit: boolean
    access: 'public' | 'private' | 'none'
}

export async function createProject(name: string | undefined, opts: ScaffoldOptions) {
    const config = await collectConfig(name, opts)
    const templates = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../templates/default')

    await prepareDirectory(config.dir, opts.force)

    console.log(dim('\n🔍 Fetching versions...'))
    const versions = await fetchVersions(config)

    console.log(`\n📂 Setting up in ${green(config.dir)}...`)
    await copyTemplate(templates, config.dir)
    await updatePackageJson(config, versions)
    await writeConfigs(config, templates)
    await normalizeEOL(config.dir)

    if (config.initGit) initGit(config.dir)
    await installDependencies(config.dir)

    console.log(`\n✅ ${bold(config.name)} is ready!`)
    console.log(`\n  cd ${config.name}`)
    console.log(`  npm run dev\n`)
}

async function prepareDirectory(dir: string, force?: boolean) {
    const exists = await fs.pathExists(dir)
    if (!exists) return fs.ensureDir(dir)

    const files = await fs.readdir(dir)
    if (files.filter(f => f !== '.git').length === 0) return

    if (!force) {
        const { overwrite } = await prompts({
            type: 'confirm',
            name: 'overwrite',
            message: `Directory ${path.basename(dir)} is not empty. Overwrite?`,
            initial: false
        }, { onCancel: () => process.exit(1) })

        if (!overwrite) {
            console.log(red('✖ Cancelled'))
            process.exit(1)
        }
    }

    // Preserve .git if it exists, clear everything else
    for (const file of files) {
        if (file === '.git') continue
        await fs.remove(path.join(dir, file))
    }
}

async function fetchVersions(config: ProjectConfig) {
    const [typescript, tsup, vitest, env] = await Promise.all([
        getLatestVersion('typescript'),
        getLatestVersion('tsup'),
        config.vitest ? getLatestVersion('vitest') : 'latest',
        config.vitest && config.testEnv !== 'node' ? getLatestVersion(config.testEnv) : 'latest'
    ])
    return { typescript, tsup, vitest, env }
}

async function copyTemplate(src: string, dest: string) {
    await fs.copy(src, dest, {
        filter: (s) => {
            const rel = path.relative(src, s)
            return rel !== 'test' && !rel.startsWith('licenses') && !rel.startsWith('configs') && rel !== 'LICENSE'
        }
    })

    const gitignore = path.join(dest, '_gitignore')
    if (await fs.pathExists(gitignore)) {
        await fs.move(gitignore, path.join(dest, '.gitignore'))
    }
}

async function updatePackageJson(config: ProjectConfig, versions: { typescript: string, tsup: string, vitest: string, env: string }) {
    const pkgPath = path.join(config.dir, 'package.json')
    const pkg = await fs.readJson(pkgPath)

    const username = config.author || 'username'

    pkg.name = config.name
    pkg.description = config.description
    pkg.author = {
        name: username,
        url: `https://github.com/${username}`
    }
    pkg.license = config.license

    if (pkg.repository?.url) {
        pkg.repository.url = `git+https://github.com/${username}/${config.name}.git`
    }

    pkg.devDependencies.typescript = versions.typescript
    pkg.devDependencies.tsup = versions.tsup

    if (config.vitest) {
        pkg.scripts.test = 'vitest run'
        pkg.devDependencies.vitest = versions.vitest
        if (config.testEnv !== 'node') pkg.devDependencies[config.testEnv] = versions.env
    }

    const devDeps = pkg.devDependencies
    delete pkg.devDependencies

    if (config.access === 'public') pkg.publishConfig = { access: 'public' }
    if (config.access === 'private') pkg.private = true

    pkg.devDependencies = devDeps

    await fs.writeJson(pkgPath, pkg, { spaces: 2 })

    const licenseTxt = await getLicense(config.license, config.author)
    await fs.writeFile(path.join(config.dir, 'LICENSE'), licenseTxt)
}

async function writeConfigs(config: ProjectConfig, templatesDir: string) {
    const configs = path.join(templatesDir, 'configs')
    const platforms = { node: 'node', browser: 'browser', isomorphic: 'neutral' } as const

    const tsupConfig = (await fs.readFile(path.join(configs, 'tsup.config.ts'), 'utf-8'))
        .replace(/{{platform}}/g, platforms[config.target])
    await fs.writeFile(path.join(config.dir, 'tsup.config.ts'), tsupConfig)

    if (config.target === 'node') {
        const tsConfigPath = path.join(config.dir, 'tsconfig.json')
        const tsConfig = await fs.readJson(tsConfigPath)
        tsConfig.compilerOptions.lib = tsConfig.compilerOptions.lib.filter((l: string) => l !== 'DOM')
        await fs.writeJson(tsConfigPath, tsConfig, { spaces: 2 })
    }

    if (config.vitest) {
        const vitestConfig = (await fs.readFile(path.join(configs, 'vitest.config.ts'), 'utf-8'))
            .replace(/{{environment}}/g, config.testEnv)
        await fs.writeFile(path.join(config.dir, 'vitest.config.ts'), vitestConfig)
        await fs.copy(path.join(templatesDir, 'test'), path.join(config.dir, 'test'))
    }
}

function initGit(dir: string) {
    console.log(dim('Initializing git...'))
    try {
        execSync('git init', { cwd: dir, stdio: 'ignore' })
        console.log(green('✔ Git initialized'))
    } catch { }
}

async function installDependencies(dir: string) {
    const { install } = await prompts({
        type: 'confirm',
        name: 'install',
        message: 'Install dependencies?',
        initial: true
    }, { onCancel: () => process.exit(1) })

    if (!install) return

    const { manager } = await prompts({
        type: 'select',
        name: 'manager',
        message: 'Package manager:',
        choices: [
            { title: 'npm', value: 'npm' },
            { title: 'pnpm', value: 'pnpm' },
            { title: 'yarn', value: 'yarn' },
            { title: 'bun', value: 'bun' }
        ]
    })

    console.log(dim(`Installing with ${manager}...`))
    try {
        execSync(`${manager} install`, { cwd: dir, stdio: 'inherit' })
        console.log(green('\n✔ Installed'))
    } catch {
        console.error(red('\n✖ Failed to install'))
    }
}

async function collectConfig(name: string | undefined, opts: ScaffoldOptions): Promise<ProjectConfig> {
    const onCancel = () => process.exit(1)

    if (!name) {
        const res = await prompts({
            type: 'text',
            name: 'name',
            message: 'Project name:',
            initial: 'my-library',
            validate: v => v.trim() ? true : 'Required'
        }, { onCancel })
        name = res.name
    }

    const dir = path.resolve(process.cwd(), name!)

    // Flattened prompts where possible for brevity
    const answers = await prompts([
        {
            type: opts.target ? null : 'select',
            name: 'target',
            message: 'Target:',
            choices: [
                { title: 'Node.js', value: 'node' },
                { title: 'Browser', value: 'browser' },
                { title: 'Isomorphic', value: 'isomorphic' }
            ]
        },
        {
            type: opts.vitest ? null : 'confirm',
            name: 'vitest',
            message: 'Add Vitest?',
            initial: true
        }
    ], { onCancel })

    const target = opts.target || answers.target
    const useVitest = opts.vitest || answers.vitest

    let testEnv = 'node'
    if (useVitest && target !== 'node') {
        const res = await prompts({
            type: 'select',
            name: 'env',
            message: 'Test Environment:',
            choices: [
                { title: 'Node', value: 'node' },
                { title: 'Happy DOM', value: 'happy-dom' },
                { title: 'JSDOM', value: 'jsdom' }
            ]
        }, { onCancel })
        testEnv = res.env
    }

    const meta = await prompts([
        { type: 'text', name: 'description', message: 'Description:' },
        { type: 'text', name: 'author', message: 'Author:' },
        { type: 'select', name: 'license', message: 'License:', choices: [...LICENSES] }
    ], { onCancel })

    const initGit = opts.git ?? await prompts({
        type: 'confirm',
        name: 'git',
        message: 'Initialize git?',
        initial: true
    }, { onCancel }).then(r => r.git)

    const access = opts.public ? 'public' : await prompts({
        type: 'select',
        name: 'access',
        message: 'Access:',
        choices: [
            { title: 'Public', value: 'public' },
            { title: 'Private', value: 'private' },
            { title: 'None', value: 'none' }
        ]
    }, { onCancel }).then(r => r.access)

    return {
        name: name!,
        dir,
        target,
        vitest: useVitest,
        testEnv: testEnv as ProjectConfig['testEnv'],
        description: meta.description,
        author: meta.author,
        license: meta.license,
        initGit,
        access
    }
}



async function normalizeFile(filePath: string) {
    try {
        const content = await fs.readFile(filePath, 'utf-8')
        const normalized = content.replace(/\r\n|\r|\n/g, os.EOL)
        if (content !== normalized) {
            await fs.writeFile(filePath, normalized, 'utf-8')
        }
    } catch {
        // Ignore read errors (e.g. binary files failing utf-8 decode or locks)
    }
}


async function normalizeEOL(root: string) {
    const files = await fs.readdir(root, { withFileTypes: true })
    
    for (const file of files) {
        if (file.name === '.git') continue
        
        const fullPath = path.join(root, file.name)
        
        if (file.isDirectory()) {
            await normalizeEOL(fullPath)
        } else if (file.isFile()) {
            // Binary guard
            if (/\.(png|jpg|jpeg|gif|ico|woff|woff2|node)$/i.test(file.name)) continue
            await normalizeFile(fullPath)
        }
    }
}
