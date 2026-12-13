import { readBook, readChats, readOpenChat } from "./book-server";
import { readReader } from "./reader-server";
import { serverState } from "./server-state";

export const serverRead = serverState({
  chats: (signal) => readChats({ signal }),
  openChat: (session, signal) => readOpenChat({ data: session, signal }),
  readerPage: (signal) => readReader({ signal }),
  bookPage: (md5, signal) => readBook({ data: md5, signal }),
});
