const { packager } = require('@electron/packager');
const path = require('path');
const platform = process.argv[2] || 'darwin', arch = process.argv[3] || 'arm64';
const docTypes = [
  ['Word document', ['docx'], 'Editor'], ['PDF document', ['pdf'], 'Viewer'], ['Rich Text document', ['rtf'], 'Editor'],
  ['Plain text', ['txt', 'text'], 'Editor'], ['Markdown', ['md', 'markdown'], 'Editor'],
];
packager({
  dir: path.join(__dirname, '..'), out: path.join(__dirname, '..', 'dist'), overwrite: true,
  platform, arch, name: 'Quill', executableName: platform === 'darwin' ? 'Quill' : 'quill',
  appBundleId: 'app.quill.writer', appCategoryType: 'public.app-category.productivity',
  appCopyright: 'Quill', appVersion: '1.0.0', buildVersion: '1',
  icon: path.join(__dirname, 'icon', 'Quill.icns'), asar: true, prune: true, darwinDarkModeSupport: true,
  ignore: [/^\/test($|\/)/, /^\/build($|\/)/, /^\/dist($|\/)/, /^\/\.git/],
  extendInfo: {
    CFBundleDocumentTypes: docTypes.map(([name, exts, role]) => ({ CFBundleTypeName: name, CFBundleTypeExtensions: exts, CFBundleTypeRole: role, LSHandlerRank: 'Alternate' })),
    NSHumanReadableCopyright: 'Quill — a writing studio',
    LSMinimumSystemVersion: '12.0',
  },
}).then(p => console.log('packaged', p.join(' ')));
