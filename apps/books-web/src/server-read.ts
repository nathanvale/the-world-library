import { readChats, readOpenChat } from "./book-server";
import { readReader } from "./reader-server";
import { serverState } from "./server-state";

export const serverRead = serverState({
  chats: () => readChats(),
  openChat: (session) => readOpenChat({ data: session }),
  readerPage: () => readReader(),
});
