import { describe, expect, it } from 'vitest'
import { chunkEvery, parseRanges } from './ranges'

describe('parseRanges', () => {
  it('解析逗号/中文分隔的单页与闭区间（1 起始转 0 起始）', () => {
    expect(parseRanges('1-3, 5，7; 9；10', 10)).toEqual([[0, 1, 2], [4], [6], [8], [9]])
  })

  it('支持省略起点或终点的开区间', () => {
    expect(parseRanges('-2, 4-', 5)).toEqual([[0, 1], [3, 4]])
  })

  it('空字符串或仅分隔符时抛出明确错误', () => {
    expect(() => parseRanges('   , ， ', 5)).toThrow(/为空/)
  })

  it('非法语法时抛出明确错误', () => {
    expect(() => parseRanges('abc', 5)).toThrow(/无法解析/)
    expect(() => parseRanges('-', 5)).toThrow(/无法解析/)
  })

  it('越界或倒序区间时抛出明确错误', () => {
    expect(() => parseRanges('0-2', 5)).toThrow(/越界/)
    expect(() => parseRanges('4-6', 5)).toThrow(/越界/)
    expect(() => parseRanges('4-2', 5)).toThrow(/越界/)
  })
})

describe('chunkEvery', () => {
  it('按固定页数均匀与非均匀分组', () => {
    expect(chunkEvery(5, 2)).toEqual([[0, 1], [2, 3], [4]])
    expect(chunkEvery(4, 2)).toEqual([[0, 1], [2, 3]])
  })

  it('总页数为 0 时返回空数组', () => {
    expect(chunkEvery(0, 3)).toEqual([])
  })

  it('非正整数份数抛出明确错误', () => {
    expect(() => chunkEvery(5, 0)).toThrow(/正整数/)
    expect(() => chunkEvery(5, -1)).toThrow(/正整数/)
    expect(() => chunkEvery(5, 1.5)).toThrow(/正整数/)
  })
})
