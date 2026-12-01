const { readFileSync } = require('fs');
const { src, dest, task, series } = require('gulp');
const clean = require('gulp-clean');
const gzip = require('gulp-gzip');
const inlineSource = require('gulp-inline-source');
const rename = require('gulp-rename');
const through2 = require('through2');

const genArray = (name, buf) => {
    let idx = 0;
    let data = `unsigned char ${name}[] = {\n  `;

    for (const value of buf) {
        idx++;

        const current = value < 0 ? value + 256 : value;

        data += '0x';
        data += (current >>> 4).toString(16);
        data += (current & 0xf).toString(16);

        if (idx === buf.length) {
            data += '\n';
        } else {
            data += idx % 12 === 0 ? ',\n  ' : ', ';
        }
    }

    return data + '};\n';
};
const genHeader = (size, buf) => {
    let data = genArray('index_html', buf);
    data += `unsigned int index_html_len = ${buf.length};\n`;
    data += `unsigned int index_html_size = ${size};\n`;
    if (process.env.TTYP) data += genArray('apple_touch_icon', readFileSync(`${buildDir}/apple-touch-icon.png`));
    return data;
};
const buildDir = process.env.TTYP ? 'dist-phone' : 'dist';
let fileSize = 0;

task('clean', () => {
    return src('dist', { read: false, allowEmpty: true }).pipe(clean());
});

task('inline', () => {
    const options = {
        compress: false,
    };

    return src(`${buildDir}/index.html`).pipe(inlineSource(options)).pipe(rename('inline.html')).pipe(dest(buildDir));
});

task(
    'default',
    series('inline', () => {
        return src(`${buildDir}/inline.html`)
            .pipe(
                through2.obj((file, enc, cb) => {
                    fileSize = file.contents.length;
                    return cb(null, file);
                })
            )
            .pipe(gzip())
            .pipe(
                through2.obj((file, enc, cb) => {
                    const buf = file.contents;
                    file.contents = Buffer.from(genHeader(fileSize, buf));
                    return cb(null, file);
                })
            )
            .pipe(rename(process.env.TTYP ? 'phone_html.h' : 'html.h'))
            .pipe(dest('../src/'));
    })
);
