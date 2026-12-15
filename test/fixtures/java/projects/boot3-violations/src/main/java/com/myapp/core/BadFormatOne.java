package com.myapp.core;

import java.util.List;
import java.util.ArrayList;

/** Badly formatted class one. */
public class BadFormatOne {
  public List<String> items() {
    List<String> list=new ArrayList<>();
    list.add("a very long string literal that definitely pushes this line well past the one hundred column limit set by the kit");
    return list;
  }
}
