/** mssql giả, CHỈ để kiểm tra lớp đọc CSDL (src/lib/db.ts): không mở kết nối nào. `setResult` = thứ driver trả về. */
let result = {};
export const setResult = (r) => (result = r);

class ConnectionPool {
  connect = async () => this;
  request = () => ({ input() {}, query: async () => result });
}
export default { ConnectionPool };
