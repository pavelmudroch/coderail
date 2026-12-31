console.log('cwd:', Deno.cwd());
console.log('env:', Deno.env.toObject());
console.log('args:', Deno.args);
console.log('execPath:', Deno.execPath());
console.log('import.meta.main:', import.meta.main);
console.log('import.meta.url:', import.meta.url);
