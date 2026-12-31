/** CSDL giả thay cho src/lib/db.ts. Mỗi kiểm thử tự khai báo dữ liệu trả về bằng `useDb`. */
let handler = null;
export const calls = [];

/** `fn(câu SQL, tham số dạng { Ten: giá trị })` → mảng dòng dữ liệu (không trả gì = rỗng). */
export function useDb(fn) {
  handler = fn;
  calls.length = 0;
}

function run(text, params = {}) {
  const values = Object.fromEntries(Object.entries(params).map(([k, p]) => [k, p.value]));
  calls.push({ text, values });
  if (!handler) throw new Error('Kiểm thử gọi CSDL mà chưa khai báo useDb(): ' + text.trim().slice(0, 80));
  return handler(text, values) || [];
}

export const executeQuery = async (text, params) => run(text, params);
export const executeNonQuery = async (text, params) => run(text, params).length;
export const executeScalar = async (text, params) => {
  const row = run(text, params)[0];
  return row ? Object.values(row)[0] : null;
};
export const getDbPool = async () => {
  throw new Error('Kiểm thử không được mở kết nối CSDL');
};

const type = Object.assign(() => type, { MAX: 'max' });
export const sql = new Proxy({}, { get: (_t, key) => (key === 'MAX' ? 'max' : type) });
