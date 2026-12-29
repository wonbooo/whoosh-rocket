/**
 * 素材管线 CLI。
 *
 * 用法：bun pipeline/cli.ts <chroma|pr|normalize|encode|check|all> [选项]
 * 目录约定见 README.md；工作区在 pipeline/work/<pack>/，最终资源进 public/pets/<pack>/anim/。
 * @module cli
 */
import { existsSync, readdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { runCheck } from './check';
import { runChroma } from './chroma';
import { PACK_PATTERN, stepDirs } from './config';
import { runEncode } from './encode';
import { IMPORT_MODES, type ImportMode, runImport } from './import';
import { runNormalize } from './normalize';
import { runPr } from './pr';

/** 解析后的命令行选项。 */
interface Options {
  pack: string;
  force: boolean;
  install: boolean;
  input: string;
  out: string;
  files: string[];
  mode: ImportMode;
  strict: boolean;
}

const HELP = `Deskling 素材管线

用法:
  bun pipeline/cli.ts <命令> [选项]

命令:
  chroma     绿幕源视频 → 透明 webm（source/*.mp4 → step02）
  pr         手工抠像 mov → 透明 webm（pr/*.mov → step02，覆盖同名）
  normalize  统一站立与画布（step02 → step03）
  encode     转 640×360 播放变体（step03 → step04，默认装进宠物包）
  check      全帧透明度、绿边和安全区检查（默认 step04）
  all        依次跑 chroma/pr → normalize → encode
  import     从任意文件夹导入并跑完整管线（需要 --input 与 --out）

选项:
  --pack <id>     宠物包 id（默认 lulu）
  --force         忽略已有产物，全部重做
  --no-install    encode 后不复制到 public/pets/<pack>/anim
  --mode <模式>   auto（默认，WebM 原画直通，其余高清）/ hd（720p）/ compact（360p）
  --strict        check / import 额外要求首尾帧像素完全一致
  --input <dir>   import 的视频文件夹
  --out <dir>     import 的播放资源输出目录
  -h, --help      显示帮助

环境变量:
  FFMPEG_PATH / FFPROBE_PATH  指定二进制；否则找 .tools/ffmpeg*/bin，再找 PATH。
`;

function parseArgs(argv: string[]): { command: string; options: Options } {
  const command = argv[0] ?? '';
  const options: Options = {
    pack: 'lulu',
    force: false,
    install: true,
    input: '',
    out: '',
    files: [],
    mode: 'auto',
    strict: false,
  };
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--pack') {
      const value = argv[index + 1];
      if (!value) throw new Error('--pack 需要一个包 id');
      options.pack = value;
      index += 1;
    } else if (arg === '--mode') {
      const value = argv[++index] as ImportMode;
      if (!IMPORT_MODES.includes(value))
        throw new Error('--mode 需要 auto / hd / compact');
      options.mode = value;
    } else if (arg === '--strict') {
      options.strict = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--no-install') {
      options.install = false;
    } else if (arg === '--input') {
      const value = argv[index + 1];
      if (!value) throw new Error('--input 需要一个文件夹路径');
      options.input = value;
      index += 1;
    } else if (arg === '--out' || arg === '--output') {
      const value = argv[index + 1];
      if (!value) throw new Error('--out 需要一个输出目录');
      options.out = value;
      index += 1;
    } else if (arg === '-h' || arg === '--help') {
      console.log(HELP);
      process.exit(0);
    } else if (arg?.startsWith('--')) {
      throw new Error(`未知选项：${arg}`);
    } else if (arg) {
      options.files.push(arg);
    }
  }
  if (command && !PACK_PATTERN.test(options.pack)) {
    throw new Error(`包 id 不合法：${options.pack}（字母/数字/下划线/短横线）`);
  }
  return { command, options };
}

function hasFile(dir: string, extension: string): boolean {
  if (!existsSync(dir)) return false;
  return readdirSync(dir, { withFileTypes: true }).some(
    (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(extension),
  );
}

function step04Files(pack: string): string[] {
  const dir = stepDirs(pack).step04;
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.webm'),
    )
    .map((entry) => join(dir, entry.name))
    .sort();
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv[0] === '-h' || argv[0] === '--help') {
    console.log(HELP);
    return;
  }
  const { command, options } = parseArgs(argv);
  if (!command) {
    console.log(HELP);
    return;
  }
  const dirs = stepDirs(options.pack);

  switch (command) {
    case 'chroma':
      await runChroma(options.pack, options.force);
      break;
    case 'pr':
      await runPr(options.pack, options.force);
      break;
    case 'normalize':
      await runNormalize(options.pack, options.force);
      break;
    case 'encode':
      await runEncode(options.pack, {
        force: options.force,
        install: options.install,
      });
      break;
    case 'check': {
      const files =
        options.files.length > 0
          ? options.files.map((file) =>
              isAbsolute(file) ? file : resolve(file),
            )
          : step04Files(options.pack);
      if (!(await runCheck(files, options.strict))) process.exitCode = 1;
      break;
    }
    case 'import': {
      if (!options.input || !options.out) {
        throw new Error('import 需要 --input <文件夹> 和 --out <输出目录>');
      }
      await runImport({
        pack: options.pack,
        input: options.input,
        output: options.out,
        mode: options.mode,
        strict: options.strict,
        force: options.force,
      });
      break;
    }
    case 'all': {
      if (hasFile(dirs.source, '.mp4'))
        await runChroma(options.pack, options.force);
      if (hasFile(dirs.pr, '.mov')) await runPr(options.pack, options.force);
      if (!hasFile(dirs.step02, '.webm')) {
        throw new Error(
          `step02 里没有 webm：先放源视频跑 chroma/pr，或直接放入 ${dirs.step02}`,
        );
      }
      await runNormalize(options.pack, options.force);
      await runEncode(options.pack, {
        force: options.force,
        install: options.install,
      });
      break;
    }
    default:
      throw new Error(`未知命令：${command}\n\n${HELP}`);
  }
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
