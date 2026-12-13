import { readBook, readChats, readOpenChat } from "./book-server";
import { readReader } from "./reader-server";
import { serverState } from "./server-state";

export const serverRead = serverState({
  chats: () => readChats(),
  openChat: (session) => readOpenChat({ data: session }),
  readerPage: () => readReader(),
  bookPage: (md5) => readBook({ data: md5 }),
});
