/** The few file operations trips are kept with. Paths are relative, separated by "/". */
export interface Folder {
  /** Names directly inside `dir` ("" for the top); empty when it does not exist. */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<Blob | undefined>;
  /** Creates missing folders on the way, and replaces the file whole or not at all. */
  write(path: string, data: Blob): Promise<void>;
  /** Removes a file, or a folder with everything in it. Nothing there is not an error. */
  remove(path: string): Promise<void>;
  /**
   * Renames a file within its folder (`to` is the same folder's path), moving no data
   * (spec/trip-format.md, "Names follow edits"). Nothing at `from` is not an error.
   */
  rename(from: string, to: string): Promise<void>;
}
