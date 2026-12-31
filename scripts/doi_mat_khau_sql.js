/**
 * Đổi mật khẩu tài khoản SQL của app rồi ghi vào các tệp env. Mật khẩu gõ tay, không hiện, không ghi log.
 *   node scripts/doi_mat_khau_sql.js --check <env> [env khác...]   chỉ kiểm tra, không đổi gì
 *   node scripts/doi_mat_khau_sql.js <env> [env khác...]           đổi (chạy lại được: SQL đã đổi thì chỉ sửa env)
 *   thêm --tu-tao: tự tạo mật khẩu ngẫu nhiên, không hỏi (mật khẩu nằm trong tệp env)
 * Trên VPS cần NODE_PATH=/opt/chumchum-tools/node_modules
 */
const crypto = require('crypto')
const fs = require('fs')
const sql = require('mssql')

const args = process.argv.slice(2)
const check = args.includes('--check')
const auto = args.includes('--tu-tao')
const files = args.filter((a) => !a.startsWith('--'))

const get = (text, key) => {
  const m = new RegExp(`^${key}=(.*)$`, 'm').exec(text)
  return m ? m[1].trim().replace(/^(["'])(.*)\1$/, '$2') : ''
}

async function connect(text, password) {
  const pool = new sql.ConnectionPool({
    server: get(text, 'MSSQL_SERVER'),
    port: Number(get(text, 'MSSQL_PORT')) || 1433,
    database: get(text, 'MSSQL_DATABASE'),
    user: get(text, 'MSSQL_USER'),
    password,
    options: { encrypt: get(text, 'MSSQL_ENCRYPT') === 'true', trustServerCertificate: true },
    connectionTimeout: 15000,
  })
  await pool.connect()
  return pool
}

async function canLogin(text, password) {
  try {
    await (await connect(text, password)).close()
    return true
  } catch (e) {
    if (e.code === 'ELOGIN') return false
    throw e
  }
}

function askHidden(label) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process
    if (!stdin.isTTY) return reject(new Error('Phải chạy trong cửa sổ terminal để gõ mật khẩu (ssh cần thêm -t)'))
    stdout.write(label)
    stdin.setRawMode(true)
    stdin.setEncoding('utf8')
    stdin.resume()
    let value = ''
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          stdin.setRawMode(false)
          stdout.write('\nĐã dừng, chưa đổi gì.\n')
          process.exit(1)
        }
        if (ch === '\r' || ch === '\n') {
          stdin.off('data', onData)
          stdin.setRawMode(false)
          stdin.pause()
          stdout.write('\n')
          // Bỏ dấu đánh dấu đoạn dán mà một số terminal tự chèn
          return resolve(value.replace(/\u001b?\[20[01]~/g, ''))
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1)
        else if (ch >= ' ') value += ch
      }
    }
    stdin.on('data', onData)
  })
}

function randomPassword() {
  for (;;) {
    const p = crypto.randomBytes(48).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 32)
    if (!passwordProblems(p).length) return p
  }
}

function passwordProblems(p) {
  if (!p) return ['không nhận được ký tự nào (dán chưa ăn, thử chuột phải để dán)']
  const list = []
  if (p.length < 16 || p.length > 64) list.push(`đang dài ${p.length} ký tự, cần 16-64`)
  if (/[^A-Za-z0-9]/.test(p)) list.push('có dấu cách, dấu tiếng Việt hoặc ký tự đặc biệt')
  if (!/[a-z]/.test(p)) list.push('thiếu chữ thường')
  if (!/[A-Z]/.test(p)) list.push('thiếu chữ hoa')
  if (!/[0-9]/.test(p)) list.push('thiếu số')
  return list
}

async function main() {
  if (!files.length) throw new Error('Thiếu đường dẫn tệp env')
  const envs = files.map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }))
  const main = envs[0]
  const user = get(main.text, 'MSSQL_USER')
  const oldPassword = get(main.text, 'MSSQL_PASSWORD')
  if (!user || !oldPassword) throw new Error(`${main.file} thiếu MSSQL_USER / MSSQL_PASSWORD`)

  for (const e of envs) {
    e.same = get(e.text, 'MSSQL_USER') === user
    const ok = await canLogin(e.text, get(e.text, 'MSSQL_PASSWORD'))
    console.log(`${e.file}: tài khoản ${get(e.text, 'MSSQL_USER')}, CSDL ${get(e.text, 'MSSQL_DATABASE')} - ${ok ? 'đăng nhập được' : 'KHÔNG đăng nhập được'}${e.same ? '' : ' (tài khoản khác, sẽ bỏ qua)'}`)
  }
  if (check) return

  const next = auto ? randomPassword() : await askHidden('Mật khẩu SQL mới (không hiện khi gõ): ')
  const problems = passwordProblems(next)
  if (problems.length) throw new Error(`Mật khẩu chưa hợp lệ, chưa đổi gì: ${problems.join('; ')}`)
  if (!auto && (await askHidden('Gõ lại mật khẩu mới: ')) !== next) throw new Error('Hai lần gõ không giống nhau, chưa đổi gì')
  if (next === oldPassword) throw new Error('Mật khẩu mới trùng mật khẩu cũ')

  if (await canLogin(main.text, next)) {
    console.log('SQL Server đã dùng mật khẩu này, chỉ cập nhật tệp env.')
  } else {
    const pool = await connect(main.text, oldPassword)
    const q = (s) => `N'${s.replace(/'/g, "''")}'`
    await pool.request().batch(`ALTER LOGIN [${user.replace(/]/g, ']]')}] WITH PASSWORD = ${q(next)} OLD_PASSWORD = ${q(oldPassword)}`)
    await pool.close()
    console.log('Đã đổi mật khẩu trên SQL Server.')
  }

  for (const e of envs) {
    if (!e.same) continue
    fs.writeFileSync(e.file, e.text.replace(/^MSSQL_PASSWORD=[^\r\n]*/m, () => `MSSQL_PASSWORD=${next}`))
    const ok = await canLogin(e.text, next)
    console.log(`${e.file}: đã sửa, ${ok ? 'đăng nhập được' : 'KHÔNG đăng nhập được - cần xem lại'}`)
  }
}

main().catch((e) => {
  console.error('Lỗi:', e.message)
  process.exit(1)
})
