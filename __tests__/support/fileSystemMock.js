const files = new Set();
const directories = new Set();
const Paths = { document: { uri: 'file:///app-documents' } };

function uriFor(value) {
  if (value instanceof Directory || value instanceof File) return value.uri;
  if (value && typeof value.uri === 'string') return value.uri;
  return String(value);
}

class Directory {
  constructor(...parts) {
    const root = parts.shift();
    this.uri = [uriFor(root), ...parts.map(String)].join('/');
  }

  get exists() { return directories.has(this.uri); }

  create() { directories.add(this.uri); }
}

class File {
  constructor(...parts) {
    const root = parts.shift();
    this.uri = [uriFor(root), ...parts.map(String)].join('/');
  }

  get exists() { return files.has(this.uri); }

  async copy(destination) {
    if (!this.exists) throw new Error('Source file is missing');
    if (module.exports.__copyError) throw module.exports.__copyError;
    const target = uriFor(destination);
    files.add(target);
  }

  delete() { files.delete(this.uri); }
}

function reset() {
  files.clear();
  directories.clear();
  module.exports.__copyError = null;
}

module.exports = { Directory, File, Paths, __files: files, __directories: directories, __reset: reset, __copyError: null };
